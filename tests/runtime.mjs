// What happens when a game runs: input, crashes, saving, sound, C++.
// --only regex runs some of them.
import { launch, openPlayer } from './browser.mjs';
import { createCompiler } from './node-toolchain.mjs';

const only = process.argv.includes('--only') ? new RegExp(process.argv[process.argv.indexOf('--only') + 1]) : /./;
const C = (body, before = '') => `#include "raylib.h"\n#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n${before}\nint main(void)\n{\n${body}\n}\n`;
const W = 'InitWindow(400, 300, "t"); SetTargetFPS(60);';

// {code, file, act(player), times, want: parts of what it prints, end: 'exit 0' | 'crash' | 'running'}
const TESTS = {
  input: {
    code: C(`${W} while (!WindowShouldClose()) { BeginDrawing(); EndDrawing(); if (IsKeyPressed(KEY_A)) printf("A pressed\\n"); if (IsKeyReleased(KEY_A)) printf("A released\\n"); int ch = GetCharPressed(); if (ch) printf("char %c\\n", ch); if (IsMouseButtonPressed(0)) printf("click %d %d\\n", GetMouseX(), GetMouseY()); if (GetMouseWheelMove() != 0) printf("wheel\\n"); } CloseWindow(); return 5;`),
    async act({ page }) {
      await page.waitForTimeout(300);
      await page.keyboard.press('a');
      await page.waitForTimeout(100);
      await page.mouse.click(400, 225);
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(100);
      await page.keyboard.press('Escape');
    },
    want: ['A pressed', 'A released', 'char a', 'click 200 150', 'wheel'], end: 'exit 5',
  },
  null: { code: C('P *p = NULL; printf("go\\n"); return get(p);', 'typedef struct { int x; } P; int get(P *p) { return p->x; }'), want: ['go', 'null pointer'], end: 'crash' },
  bounds: { code: C('int i = GetRandomValue(5, 9); a[i] = 1; return a[0];', 'int a[4];'), want: ['main.c:', 'index', 'outside the array'], end: 'exit 0' },
  divide: { code: C('int z = GetRandomValue(0, 0); printf("%d", 5/z); return 0;'), want: ['division by zero'], end: 'crash' },
  memory: { code: C('int *p = (int *)0x7ffffff0; *p = 1; return 0;'), end: 'crash' },
  stack: { code: C('return f(1);', 'volatile int k = 1; int f(int n) { volatile char b[256]; b[0] = n; return f(n + k) + b[0]; }'), end: 'crash' },
  assert: { code: C('int score = 3; assert(score == 4); return 0;', '#include <assert.h>'), want: ['score == 4'], end: 'crash' },
  abort: { code: C('abort();'), end: 'crash' },
  exit: { code: C('printf("x"); exit(7);'), want: ['x'], end: 'exit 7' },
  loop: { code: C('printf("spin\\n"); volatile int x = 0; while (1) { x++; }'), want: ['spin'], end: 'running' },
  sleep: { code: C('InitWindow(100, 100, "s"); double t = GetTime(); usleep(200000); WaitTime(0.1); printf("slept %d\\n", GetTime() - t > 0.29); return 0;', '#include <unistd.h>'), want: ['slept 1'], end: 'exit 0' },
  longjmp: { code: C('int r = setjmp(j); if (r) { printf("jumped %d\\n", r); return 0; } f(); return 1;', '#include <setjmp.h>\njmp_buf j; void f(void) { longjmp(j, 3); }'), want: ['jumped 3'], end: 'exit 0' },
  cpp: {
    file: 'main.cpp', want: ['21', 'caught vector', 'dtor', 'boom'], end: 'crash',
    code: '#include <raylib.h>\n#include <iostream>\n#include <vector>\n#include <stdexcept>\n#include <memory>\n#include <map>\n#include <string>\nstruct A { virtual ~A() { std::cout << "dtor\\n"; } virtual int v() { return 1; } };\nstruct B : A { int v() override { return 2; } };\nint main() {\n  std::map<std::string, int> m{{"a", 1}};\n  { std::unique_ptr<A> a = std::make_unique<B>(); std::cout << a->v() << m["a"] << std::endl; }\n  try { std::vector<int> v(3); v.at(9) = 1; } catch (const std::exception &e) { std::cout << "caught " << e.what() << std::endl; }\n  throw std::runtime_error("boom");\n}\n',
  },
  save: { times: 2, code: C('int n = 0; if (FileExists("save.txt")) { char *t = LoadFileText("save.txt"); n = atoi(t); } printf("n=%d\\n", n); SaveFileText("save.txt", (char *)TextFormat("%d", n + 1)); WaitTime(0.3); return 0;'), want: ['n=1'], end: 'exit 0' },
  audio: { code: C(`${W} InitAudioDevice(); AudioStream s = LoadAudioStream(44100, 16, 1); SetAudioStreamCallback(s, cb); PlayAudioStream(s); for (int i = 0; i < 40; i++) { BeginDrawing(); EndDrawing(); } printf("ready %d called %d\\n", IsAudioDeviceReady(), calls > 0); CloseAudioDevice(); CloseWindow(); return 0;`, 'static int calls = 0; void cb(void *b, unsigned f) { calls++; memset(b, 0, f*2); }'), want: ['ready 1 called 1'], end: 'exit 0' },
  mainloop: { code: C(`${W} emscripten_set_main_loop(update, 0, 1); return 0;`, '#include <emscripten/emscripten.h>\nint n = 0; void update(void) { BeginDrawing(); EndDrawing(); if (++n == 10) { printf("ten\\n"); emscripten_cancel_main_loop(); } }'), want: ['ten'] },
  shader: {
    want: ['valid 1 1'], end: 'exit 0',
    // Desktop GLSL, with what OpenGL ES doesn't allow: an int for a float, and a uniform's initial value.
    code: C(`${W} Shader s = LoadShaderFromMemory(0, fs); BeginDrawing(); ClearBackground(BLACK); BeginShaderMode(s); DrawRectangle(0, 0, 400, 300, WHITE); EndShaderMode(); rlDrawRenderBatchActive(); Image i = LoadImageFromScreen(); Color c = GetImageColor(i, 200, 150); EndDrawing(); printf("valid %d %d\\n", IsShaderValid(s), c.g > 250 && c.r < 5); return 0;`,
      '#include "rlgl.h"\nstatic const char *fs = "#version 330\\nout vec4 finalColor;\\nuniform float green = 1;\\nvoid main() { float none = 1/2; finalColor = vec4(none, green, 0, 1); }\\n";'),
  },
};

const [compiler, browser] = await Promise.all([createCompiler({ cpp: true }), launch()]);
let failed = 0;
await Promise.all(Object.entries(TESTS).filter(([n]) => only.test(n)).map(async ([name, t]) => {
  const player = await openPlayer(browser);
  const wrong = [];
  try {
    const built = compiler.build(new Map([[t.file || 'main.c', t.code]]));
    if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
    for (let i = 0; i < (t.times || 1); i++) {
      await player.run(built.wasm);
      await player.waitFor('state');
      await player.page.locator('iframe').focus();
      await t.act?.(player);
      const over = player.page.waitForFunction(() => window.events.some((e) => e.type === 'exit' || e.type === 'crash'), null, { timeout: t.end === 'running' || !t.end ? 1500 : 8000 });
      await over.catch(() => {});
      await player.page.waitForTimeout(100);
    }
    const events = await player.events();
    const last = events.find((e) => e.type === 'exit' || e.type === 'crash');
    const end = !last ? 'running' : last.type === 'crash' ? 'crash' : `exit ${last.code}`;
    const text = `${(await player.log()).map((l) => l.text).join('\n')}\n${last?.message || ''}`;
    if (t.end && end !== t.end) wrong.push(`it ended with “${end}” instead of “${t.end}”`);
    for (const part of t.want || []) if (!text.includes(part)) wrong.push(`“${part}” is missing in:\n${text.replace(/^INFO.*\n/gm, "")}`);
  } catch (e) { wrong.push(e.message); }
  if (wrong.length) failed++;
  console.log(`${name}: ${wrong.length ? `FAILED\n  ${wrong.join('\n  ')}` : 'ok'}`);
  // The page of a game that never ends doesn't close by itself.
  await Promise.race([player.close(), new Promise((r) => { setTimeout(r, 2000); })]);
}));
await browser.close();
process.exit(failed ? 1 : 0);
