// Runs games in a real browser, for the tests: a page with the player in a
// frame, as in the editor.
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as playwright from 'playwright';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png' };

/** Serves folders at a free port. extra: {'/path': text}. */
export async function serve(folders, extra = {}) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (extra[path] !== undefined) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(extra[path]); return; }
    if (!path.includes('..')) {
      for (const folder of folders) {
        const file = join(folder, path.endsWith('/') ? `${path}index.html` : path);
        if (existsSync(file) && extname(file)) {
          res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' });
          res.end(readFileSync(file));
          return;
        }
      }
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** Playwright's Chromium, or an older one that an earlier version downloaded. */
export async function launch(name = process.env.MANTA_BROWSER || 'chromium') {
  // The Firefox that's installed on this computer.
  if (name === 'firefox') return playwright.firefox.launch({ channel: 'moz-firefox' });
  const options = name === 'chromium' ? { args: ['--use-angle=metal', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist'] } : {};
  try {
    return await playwright[name].launch({ ...options, ...(name === 'chromium' ? { channel: 'chromium' } : {}) });
  } catch (e) {
    const cache = join(homedir(), 'Library/Caches/ms-playwright');
    if (name !== 'chromium' || !existsSync(cache)) throw e;
    for (const folder of readdirSync(cache).filter((f) => /^chromium-/.test(f)).sort().reverse()) {
      const base = join(cache, folder);
      for (const arch of readdirSync(base).filter((f) => f.startsWith('chrome-mac'))) {
        const app = readdirSync(join(base, arch)).find((f) => f.endsWith('.app'));
        const file = join(base, arch, app, 'Contents/MacOS', app.replace('.app', ''));
        if (existsSync(file)) return playwright.chromium.launch({ ...options, executablePath: file });
      }
    }
    throw e;
  }
}

const HOST = `<!doctype html><title>host</title><body style="margin:0"><script>
let frame;
window.events = [];
window.start = async ({ wasm, files, options = {} }) => {
  frame?.remove();
  window.events = [];
  frame = document.createElement('iframe');
  frame.style = 'border:0;width:100vw;height:100vh;display:block';
  frame.src = '/player.html';
  frame.allow = 'fullscreen *; gamepad *; autoplay *; clipboard-read *; clipboard-write *';
  frame.sandbox = 'allow-scripts allow-pointer-lock allow-popups allow-downloads allow-modals';
  document.body.append(frame);
  await new Promise((done) => { window.ready = done; });
  const map = new Map(Object.entries(files).map(([p, d]) => [p, Uint8Array.fromBase64(d)]));
  window.t0 = performance.now();
  frame.contentWindow.postMessage({ type: 'run', game: { wasm: Uint8Array.fromBase64(wasm), files: map, saves: window.saves, args: options.args }, ...options }, '*');
};
window.post = (m) => frame.contentWindow.postMessage(m, '*');
window.saves = new Map();
addEventListener('message', (e) => {
  if (!e.data?.manta) return;
  if (e.data.type === 'ready') window.ready();
  if (e.data.type === 'save') window.saves.set(e.data.path, e.data.data);
  window.events.push({ ...e.data, at: performance.now() - (window.t0 || 0) });
});
</script>`;

/** A page that can run games: {page, run(wasm, files, options), events(), waitFor(type)}. */
export async function openPlayer(browser, { width = 800, height = 450 } = {}) {
  const site = await serve([fileURLToPath(new URL('../build/player', import.meta.url))], { '/host.html': HOST });
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`${site.url}/host.html`);
  const events = () => page.evaluate(() => window.events.map((e) => ({ ...e, blob: undefined })));
  return {
    page,
    events,
    async run(wasm, files = {}, options = {}) {
      const base64 = Object.fromEntries(Object.entries(files).map(([p, d]) => [p, Buffer.from(d).toString('base64')]));
      await page.evaluate((o) => window.start(o), { wasm: Buffer.from(wasm).toString('base64'), files: base64, options });
    },
    post: (m) => page.evaluate((x) => window.post(x), m),
    async waitFor(type, timeout = 8000) {
      await page.waitForFunction((t) => window.events.some((e) => e.type === t), type, { timeout, polling: 30 });
      return (await events()).find((e) => e.type === type);
    },
    log: async () => (await events()).filter((e) => e.type === 'log').flatMap((e) => e.lines),
    async close() { await page.close(); site.close(); },
  };
}
