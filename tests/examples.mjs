// Compiles raylib's own examples and runs each one in a browser, unchanged.
//
//   node tests/examples.mjs <raylib folder> [--only regex] [--pages 9] [--shots folder] [--desktop]
//
// Fails when one doesn't compile, crashes, or prints a shader error.

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { launch, openPlayer } from './browser.mjs';
import { createCompiler } from './node-toolchain.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const root = join(args[0], 'examples');
const only = new RegExp(option('--only', '.'));
const pages = +option('--pages', 9);
const shots = option('--shots', '');

// These need something that raylib alone doesn't have: a desktop OpenGL
// header, or a header that's in the resources folder.
const SKIP = new Set(['embedded_files_loading', 'gl_scissor_shapes', 'raylib_opengl_interop', 'rlgl_standalone']);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

const jobs = [];
for (const group of readdirSync(root)) {
  const dir = join(root, group);
  if (!statSync(dir).isDirectory()) continue;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.c')) continue;
    const id = basename(name, '.c');
    if (SKIP.has(id) || !only.test(id)) continue;
    jobs.push({ id, dir, source: name });
  }
}

const compiler = await createCompiler({ cpp: false });
const headers = new Map();
function headersOf(dir) {
  if (!headers.has(dir)) headers.set(dir, [...walk(dir)].filter((p) => p.endsWith('.h')).map((p) => [relative(dir, p), readFileSync(p, 'utf8')]));
  return headers.get(dir);
}

// --desktop: with the shaders that they use on a computer (GLSL 330).
const desktop = args.includes('--desktop');

const failures = [];
const slow = [];
const browser = await launch();
if (shots) mkdirSync(shots, { recursive: true });
const queue = [...jobs];
const started = Date.now();

async function worker() {
  const player = await openPlayer(browser);
  while (queue.length) {
    const job = queue.shift();
    let code = readFileSync(join(job.dir, job.source), 'utf8');
    if (desktop) code = code.replace(/defined\(PLATFORM_DESKTOP\)/g, '1');
    const build = compiler.build(new Map([[job.source, code], ...headersOf(job.dir)]));
    if (!build.ok) { failures.push([job.id, `doesn't compile: ${build.diagnostics[0]?.message}`]); continue; }
    // Only the resources it names (some examples have 20 MB of them).
    const files = {};
    const words = new Set(code.match(/[\w-]+/g));
    const res = join(job.dir, 'resources');
    try {
      for (const path of walk(res)) {
        if (statSync(path).size > 12e6) continue;
        if (words.has(basename(path).split('.')[0]) || /\.(vs|fs|glsl|mtl|bin|png)$/.test(path)) files[relative(job.dir, path)] = readFileSync(path);
      }
    } catch { /* this group has none */ }
    try {
      await player.run(build.wasm, files);
      await player.page.waitForFunction(() => window.events.some((e) => e.type === 'crash' || e.type === 'exit') || window.events.filter((e) => e.type === 'stats').length >= 2, null, { timeout: 15000, polling: 50 });
    } catch (e) { failures.push([job.id, `never drew: ${e.message.split('\n')[0]}`]); }
    if (shots) writeFileSync(join(shots, `${job.id}.jpg`), await player.page.screenshot({ type: 'jpeg', quality: 70 }));
    const events = await player.events();
    const crash = events.find((e) => e.type === 'crash');
    if (crash) failures.push([job.id, `crashed: ${crash.message} [${crash.raw.slice(0, 160)}] ${crash.frames.map((f) => f.name).join(' < ')}`]);
    if (events.some((e) => e.type === 'exit')) failures.push([job.id, 'ended by itself']);
    const bad = (await player.log()).filter((l) => /SHADER.*(Failed|error)|Compile error|FILEIO: .*Failed|Failed to load/i.test(l.text));
    for (const line of bad.slice(0, 3)) failures.push([job.id, line.text]);
    const stats = events.filter((e) => e.type === 'stats').at(-1);
    if (stats && stats.fps < 50) slow.push([job.id, Math.round(stats.fps)]);
  }
  await player.close();
}
await Promise.all(Array.from({ length: Math.min(pages, jobs.length) }, worker));
await browser.close();
console.log(`${jobs.length} examples in ${Math.round((Date.now() - started) / 1000)} s; ${new Set(failures.map((f) => f[0])).size} with problems`);
for (const [id, text] of failures) console.log(`  ${id}: ${text}`);
if (slow.length) console.log(`Below 50 fps (with ${pages} at a time): ${slow.map(([id, fps]) => `${id} ${fps}`).join(', ')}`);
process.exit(failures.length ? 1 : 0);
