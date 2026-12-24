// Uses the built editor (dist/) as a person would. --shots folder: pictures.
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { launch, serve } from './browser.mjs';

const at = (name) => process.argv[process.argv.indexOf(name) + 1];
const shots = process.argv.includes('--shots') ? at('--shots') : '';
const only = process.argv.includes('--only') ? new RegExp(at('--only')) : null;
if (shots) mkdirSync(shots, { recursive: true });

const site = await serve([fileURLToPath(new URL('../dist', import.meta.url))]);
const browser = await launch();

const current = new AsyncLocalStorage(); // the page of each test

/** An editor of its own: nothing is saved from another test. */
async function open({ path = '', welcome = false, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, colorScheme: 'dark', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  context.setDefaultTimeout(12000);
  const page = await context.newPage();
  current.getStore().page ??= page;
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push(e.stack?.slice(0, 500) || e.message));
  await page.goto(`${site.url}/${path}`);
  await page.waitForFunction(() => window.manta?.project.open);
  const e = {
    context, page, errors,
    shot: (name) => shots && page.screenshot({ path: join(shots, `${name}.png`) }),
    async closeDialog() { await page.waitForSelector('dialog[open]'); await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]', { state: 'detached' }); },
    state: (s, timeout = 12000) => page.waitForFunction((x) => window.manta.game.state === x, s, { timeout }),
    async code(text) {
      await page.click('.cm-content');
      await page.keyboard.press('ControlOrMeta+A');
      // Not through the clipboard: the tests that run at the same time share it.
      await page.keyboard.insertText(text);
    },
    text: () => page.evaluate(() => window.manta.files.get(window.manta.tabs.active)),
    file: (p) => page.evaluate((x) => { const d = window.manta.files.get(x); return typeof d === 'string' ? d : d && [...d]; }, p),
    files: () => page.evaluate(() => [...window.manta.files.keys()].sort()),
    console: () => page.locator('.console').innerText(),
    async command(name) {
      await page.keyboard.press('ControlOrMeta+Shift+P');
      await page.fill('.palette .input', `>${name}`);
      await page.keyboard.press('Enter');
    },
    async compiler() { await page.waitForFunction(() => window.manta.compiler.state === 'ready', null, { timeout: 60000 }); },
    async download(act) {
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), act()]);
      return { name: d.suggestedFilename(), bytes: new Uint8Array(readFileSync(await d.path())) };
    },
  };
  if (!welcome) await e.closeDialog();
  return e;
}

const check = (ok, what) => { if (!ok) throw new Error(what); };
const equal = (a, b, what = '') => check(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)?.slice(0, 300)} instead of ${JSON.stringify(b)?.slice(0, 300)}`);

const PROGRAM = (body, before = '') => `#include "raylib.h"\n#include <stdio.h>\n${before}\nint main(void)\n{\n    InitWindow(320, 180, "Test");\n    SetTargetFPS(60);\n    int n = 0;\n    while (!WindowShouldClose())\n    {\n        n++;\n        BeginDrawing();\n        ClearBackground(BLUE);\n${body}\n        EndDrawing();\n    }\n    CloseWindow();\n    return 0;\n}\n`;

/** The color in the middle of a page's canvas or of the game's frame. */
async function middle(page, selector) {
  const png = await page.locator(selector).screenshot();
  return page.evaluate(async (b) => {
    const image = await createImageBitmap(new Blob([Uint8Array.fromBase64(b)]));
    const c = new OffscreenCanvas(image.width, image.height).getContext('2d');
    c.drawImage(image, 0, 0);
    return [...c.getImageData(image.width / 2, image.height / 2, 1, 1).data].slice(0, 3);
  }, png.toString('base64'));
}
const isBlue = ([r, g, b]) => b > 180 && r < 60 && g > 80 && g < 160;

const TESTS = {
  async first() {
    const e = await open({ welcome: true });
    await e.page.waitForSelector('.projects-dialog .card');
    await e.page.waitForTimeout(300);
    await e.shot('first');
    await e.page.click('.card:has-text("Platformer")');
    await e.page.waitForFunction(() => window.manta.project.name === 'Platformer');
    await e.page.keyboard.press('F5');
    await e.state('running');
    await e.page.waitForTimeout(1500);
    await e.shot('platformer');
    // The keys go to the game.
    await e.page.keyboard.press('F6');
    await e.state('paused');
    await e.page.keyboard.press('F10');
    await e.page.keyboard.press('F6');
    await e.state('running');
    await e.page.keyboard.press('Shift+F5');
    await e.state('empty');
    return e;
  },

  async problems() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM('        DrawCircle(10, 10, 5);\n        int unused = 3;'));
    await e.page.waitForFunction(() => window.manta.problems.value.length >= 1);
    await e.page.waitForSelector('.cm-lintRange-error');
    await e.page.keyboard.press('F5');
    await e.state('failed');
    await e.page.waitForTimeout(200);
    check((await e.page.locator('.problems').innerText()).includes('too few arguments'), 'the problem is listed');
    await e.shot('problems');
    return e;
  },

  async crash() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM('        if (n == 5) Hurt(0);', 'typedef struct { int hp; } Enemy;\nstatic void Hurt(Enemy *e)\n{\n    e->hp -= 1;\n}\n'));
    await e.page.keyboard.press('F5');
    await e.state('crashed');
    await e.page.waitForSelector('.line.crash .frames li');
    const text = await e.console();
    check(/null/i.test(text) && /at Hurt main\.c:6/.test(text) && /at main main\.c:/.test(text), `the trace: ${text}`);
    await e.page.waitForSelector('.cm-crash-line');
    await e.shot('crash');
    return e;
  },

  async keys() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM('        if (IsKeyPressed(KEY_A)) { printf("A pressed\\n"); fflush(stdout); }'));
    await e.page.click('.btn.run');
    await e.state('running');
    await e.page.waitForTimeout(400);
    // Without a click on the game: it has the focus once it runs.
    await e.page.keyboard.press('a');
    await e.page.waitForFunction(() => document.querySelector('.console').innerText.includes('A pressed'));
    return e;
  },

  async saves() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM('        if (n == 3) { char *t = LoadFileText("score.txt"); printf("score %s\\n", t ? t : "none"); SaveFileText("score.txt", "42"); fflush(stdout); }'));
    await e.page.keyboard.press('F5');
    await e.page.waitForFunction(() => document.querySelector('.console').innerText.includes("It's kept"));
    check((await e.console()).includes('score none'), 'nothing at first');
    await e.page.waitForTimeout(300);
    await e.page.keyboard.press('F5');
    await e.page.waitForFunction(() => document.querySelector('.console').innerText.includes('score 42'));
    return e;
  },

  async typing() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM('        \n'));
    await e.page.keyboard.press('ControlOrMeta+G').catch(() => {});
    await e.page.keyboard.press('Escape');
    await e.page.locator('.cm-line', { hasText: 'ClearBackground' }).click();
    await e.page.keyboard.press('End');
    await e.page.keyboard.press('Enter');
    await e.page.keyboard.type('DrawCir', { delay: 40 });
    await e.page.waitForSelector('.cm-tooltip-autocomplete');
    await e.page.waitForTimeout(400);
    await e.shot('autocomplete');
    check((await e.page.locator('.cm-tooltip-autocomplete').innerText()).includes('DrawCircleV'), 'raylib is suggested');
    await e.page.keyboard.press('Enter');
    await e.page.waitForTimeout(500);
    check(/DrawCir\w+\(/.test(await e.text()), 'a suggestion is inserted');
    await e.page.waitForSelector('.doc.signature');
    await e.shot('signature');
    await e.page.keyboard.press('Escape');
    // Members come from the compiler.
    await e.code(PROGRAM('', 'typedef struct { float speed; int health; } Player;\n').replace('int n = 0;', 'int n = 0;\n    Player hero = { 0 };\n    //here'));
    await e.page.locator('.cm-line', { hasText: '//here' }).click();
    await e.page.keyboard.press('End');
    await e.page.keyboard.press('Enter');
    await e.page.keyboard.type('hero.', { delay: 40 });
    await e.page.waitForFunction(() => document.querySelector('.cm-tooltip-autocomplete')?.innerText.includes('health'), null, { timeout: 15000 });
    await e.page.keyboard.press('Escape');
    // Documentation under the pointer
    await e.page.locator('.cm-line', { hasText: 'SetTargetFPS' }).locator('span', { hasText: 'SetTargetFPS' }).first().hover();
    await e.page.waitForSelector('.cm-tooltip-hover .doc-sig');
    await e.shot('hover');
    return e;
  },

  async names() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM('        DrawText(TextFormat("%d", Twice(n)), 5, 5, 20, WHITE);', 'static int Twice(int x) { return x*2; }\n'));
    await e.page.locator('.cm-line', { hasText: 'DrawText' }).getByText('Twice').first().dblclick();
    await e.page.keyboard.press('F12');
    await e.page.waitForFunction(() => document.querySelector('.cm-activeLine')?.innerText.includes('static int Twice'));
    await e.page.keyboard.press('F2');
    await e.page.waitForSelector('.dialog .input');
    await e.page.fill('.dialog .input', 'Double');
    await e.page.keyboard.press('Enter');
    await e.page.waitForFunction(() => window.manta.files.get('main.c').match(/\bDouble\b/g)?.length === 2);
    // Formatting
    await e.code('#include "raylib.h"\nint main(void){InitWindow(1,1,"x");if(1){CloseWindow();}return 0;}\n');
    await e.page.keyboard.press('Alt+Shift+F');
    await e.page.waitForFunction(() => /\n {4}InitWindow\(1, 1, "x"\);/.test(window.manta.files.get('main.c')), null, { timeout: 20000 });
    return e;
  },

  async files() {
    const e = await open();
    await e.page.keyboard.press('Alt+N');
    await e.page.fill('.dialog .input', 'src/enemy.h');
    await e.page.keyboard.press('Enter');
    await e.page.waitForFunction(() => window.manta.tabs.active === 'src/enemy.h');
    check((await e.text()).includes('#ifndef ENEMY_H'), 'a header has a guard');
    // Search in all files, and replace
    await e.page.keyboard.press('ControlOrMeta+Shift+F');
    await e.page.fill('.search .input', 'ENEMY_H');
    await e.page.waitForFunction(() => document.querySelector('.search-count')?.innerText.startsWith('2 in 1'));
    await e.page.fill('.search .input >> nth=1', 'FOE_H');
    await e.page.click('text=Replace all');
    await e.page.waitForFunction(() => window.manta.files.get('src/enemy.h').includes('#define FOE_H'));
    await e.shot('search');
    // A project keeps its files when the page loads again.
    await e.page.waitForTimeout(700);
    await e.page.reload();
    await e.page.waitForFunction(() => window.manta?.project.open);
    equal(await e.files(), ['main.c', 'src/enemy.h'], 'files after a reload');
    // Delete, undo
    await e.page.click('.activity button >> nth=0');
    await e.page.locator('.tree button', { hasText: 'main.c' }).click({ button: 'right' });
    await e.page.waitForSelector('.menu');
    await e.shot('menu');
    await e.page.click('.menu button.danger');
    await e.page.waitForFunction(() => !window.manta.files.has('main.c'));
    await e.page.click('.toast >> text=Undo');
    await e.page.waitForFunction(() => window.manta.files.has('main.c'));
    return e;
  },

  async reference() {
    const e = await open();
    await e.page.click('.activity button >> nth=2');
    await e.page.fill('.reference .input', 'drawtexturepro');
    await e.page.waitForSelector('.ref-item');
    await e.page.locator('.ref-item > button').first().click();
    await e.page.waitForSelector('.ref-details .doc-sig');
    await e.shot('reference');
    return e;
  },

  async examples() {
    const e = await open({ welcome: true });
    await e.page.click('.pages nav >> text=raylib examples');
    await e.page.waitForFunction(() => document.querySelectorAll('.card').length > 200);
    await e.page.waitForTimeout(600);
    await e.shot('examples');
    await e.page.fill('.page-tools .input', 'sprite anim');
    await e.page.click('.card');
    await e.page.waitForFunction(() => window.manta.files.size > 1);
    await e.page.keyboard.press('F5');
    await e.state('running');
    await e.page.waitForTimeout(800);
    await e.shot('example');
    return e;
  },

  async link() {
    const e = await open({ path: '?example=shapes_logo_raylib', welcome: true });
    await e.state('running');
    return e;
  },

  async tools() {
    const e = await open();
    for (const [name, folder, ext] of [['New sprite', 'sprite', '.png'], ['New sound effect', 'sfx', '.sfx'], ['New song', 'music', '.song']]) {
      await e.command(name);
      await e.page.waitForSelector('.dialog .input');
      await e.page.keyboard.press('Enter');
      await e.page.waitForFunction((x) => window.manta.tabs.active.endsWith(x), ext);
      await e.page.waitForSelector('.asset-tool:not([hidden])');
      await e.page.waitForTimeout(400);
      await e.shot(`tool-${folder}`);
    }
    await e.page.locator('.tab').first().click();
    return e;
  },

  async exports() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM(''));
    const get = (name) => e.download(async () => { await e.page.keyboard.press('ControlOrMeta+E'); await e.page.waitForSelector('.choice'); if (name === 'Web page') await e.shot('export'); await e.page.click(`.choice:has-text("${name}")`); });

    const web = unzipSync((await get('Web page')).bytes);
    const extra = {};
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'manta-'));
    for (const [n, d] of Object.entries(web)) writeFileSync(join(dir, n), d);
    const host = await serve([dir], extra);
    const game = await e.context.newPage();
    game.on('pageerror', (x) => e.errors.push(x.message));
    await game.goto(`${host.url}/index.html`);
    await game.waitForTimeout(2500);
    check(isBlue(await middle(game, 'body')), `the web export shows ${await middle(game, 'body')}`);
    if (shots) await game.screenshot({ path: join(shots, 'export-web.png') });
    host.close();

    const html = await get('One HTML file');
    writeFileSync(join(dir, 'one.html'), html.bytes);
    await game.goto(`file://${join(dir, 'one.html')}`);
    await game.waitForTimeout(3000);
    check(isBlue(await middle(game, 'body')), `the HTML export shows ${await middle(game, 'body')}`);
    await game.close();

    const desktop = unzipSync((await get('Desktop project')).bytes);
    equal(Object.keys(desktop).sort(), ['.gitignore', 'CMakeLists.txt', 'README.md', 'main.c'].map((n) => `my-game/${n}`), 'the desktop project');
    if (process.env.KEEP) writeFileSync(join(process.env.KEEP, 'desktop.zip'), zipSync(desktop));
    equal(Object.keys(unzipSync((await get('Project files')).bytes)), ['main.c'], 'the project zip');
    return e;
  },

  async share() {
    const e = await open();
    await e.code('// shared\n');
    await e.page.click('.topbar >> text=Share');
    await e.page.click('.dialog >> text=Copy');
    await e.shot('share');
    const link = await e.page.inputValue('.dialog .input');
    const other = await open({ path: link.slice(link.indexOf('#')), welcome: true });
    equal(await other.text(), '// shared\n', 'the shared code');
    check(!(await other.page.evaluate(() => location.hash)), 'the address is clean again');
    await other.context.close();
    return e;
  },

  async zip() {
    const e = await open();
    const zip = zipSync({ 'game/main.c': strToU8('int main(void) { return 0; }\n'), 'game/art/a.png': new Uint8Array([1, 2, 3]) });
    await e.page.keyboard.press('ControlOrMeta+O');
    const [chooser] = await Promise.all([e.page.waitForEvent('filechooser'), e.page.click('text=Import a zip')]);
    await chooser.setFiles({ name: 'Old game.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
    await e.page.waitForFunction(() => window.manta.project.name === 'Old game');
    equal(await e.files(), ['art/a.png', 'main.c'], 'the imported files');
    return e;
  },

  async pictures() {
    const e = await open();
    await e.compiler();
    await e.code(PROGRAM(''));
    await e.page.keyboard.press('F5');
    await e.state('running');
    const png = await e.download(() => e.page.click('[aria-label="Take a screenshot"]'));
    equal([...png.bytes.slice(1, 4)], [80, 78, 71], 'a PNG');
    await e.page.click('[aria-label="Record a video"]');
    await e.page.waitForFunction(() => window.manta.game.recording);
    await e.page.waitForTimeout(1200);
    const video = await e.download(() => e.page.click('[aria-label="Stop recording"]'));
    check(video.bytes.length > 1000, `a video of ${video.bytes.length} bytes`);
    return e;
  },

  async settings() {
    const e = await open();
    await e.compiler();
    await e.page.click('.topbar [aria-label=Settings]');
    await e.page.waitForSelector('.settings-page');
    await e.shot('settings');
    await e.page.selectOption('.settings-page select >> nth=0', 'light');
    await e.page.click('.pages nav >> text=This project');
    await e.page.fill('.setting:has-text("Defines") input', 'SPEED=7 DEBUG');
    await e.page.keyboard.press('Tab');
    await e.shot('settings-project');
    equal(JSON.parse(await e.file('manta.json')), { defines: ['SPEED=7', 'DEBUG'] }, 'manta.json');
    await e.closeDialog();
    await e.page.locator('.tab', { hasText: 'main.c' }).click();
    await e.code('#include <stdio.h>\nint main(void) { printf("speed %d\\n", SPEED); return 3; }\n');
    await e.page.keyboard.press('F5');
    await e.state('ended');
    const text = await e.console();
    check(text.includes('speed 7') && text.includes('exit code 3'), `the console: ${text}`);
    await e.shot('light');
    return e;
  },

  async phone() {
    const e = await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, welcome: true });
    await e.page.waitForSelector('.projects-dialog .card');
    await e.shot('phone-projects');
    await e.closeDialog();
    await e.page.waitForTimeout(300);
    await e.shot('phone-code');
    await e.page.click('.btn.run');
    await e.state('running');
    await e.page.waitForTimeout(500);
    await e.shot('phone-game');
    await e.page.click('.phone-bar >> text=Files');
    await e.shot('phone-files');
    await e.page.click('.phone-bar >> text=Console');
    await e.shot('phone-console');
    const wide = await e.page.evaluate(() => document.documentElement.scrollWidth);
    check(wide <= 390, `the page is ${wide} pixels wide`);
    return e;
  },
};

let failed = 0;
const queue = Object.keys(TESTS).filter((n) => !only || only.test(n));
async function work() {
  for (let name; (name = queue.shift());) {
    const started = performance.now();
    const mine = {};
    try {
      const e = await current.run(mine, TESTS[name]);
      check(!e.errors.length, `errors in the page:\n    ${e.errors.join('\n    ')}`);
      await e.context.close();
      console.log(`${name}: ok, ${((performance.now() - started) / 1000).toFixed(1)} s`);
    } catch (error) {
      failed++;
      if (shots) await mine.page?.screenshot({ path: join(shots, `failed-${name}.png`) }).catch(() => {});
      console.log(`${name}: FAILED\n  ${error.message}`);
      await mine.page?.context().close().catch(() => {});
    }
  }
}
await Promise.all(Array.from({ length: Math.min(4, queue.length) }, work));
await browser.close();
site.close();
process.exit(failed ? 1 : 0);
