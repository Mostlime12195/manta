// Compiles the starters and raylib's examples for the site, so that they run
// before the compiler has been downloaded. build.py runs this.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { prebuiltKey } from '../toolchain/prebuilt-key.js';
import { createCompiler } from './node-toolchain.mjs';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const OUT = path('../build/site/prebuilt');

function games() {
  const list = [];
  const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
  const starters = path('../editor/templates');
  for (const id of readdirSync(starters)) list.push({ id, root: join(starters, id), files: walk(join(starters, id)).map((p) => relative(join(starters, id), p)) });
  const examples = path('../build/site/examples');
  for (const e of JSON.parse(readFileSync(join(examples, 'index.json'), 'utf8'))) list.push({ id: e.id, root: join(examples, e.group), files: e.files });
  return list;
}

if (isMainThread) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const list = games();
  const count = Math.min(4, Math.max(1, availableParallelism() - 2));
  const parts = Array.from({ length: count }, (_, i) => list.filter((_, j) => j % count === i));
  const results = await Promise.all(parts.map((part) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: part });
    worker.on('message', resolve);
    worker.on('error', reject);
  })));
  const keys = results.flatMap((r) => r.keys);
  const failed = results.flatMap((r) => r.failed);
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(keys.sort()));
  console.log(`prebuilt: ${keys.length} games`);
  if (failed.length) { console.error(`These don't compile: ${failed.join(', ')}`); process.exit(1); }
} else {
  const compiler = await createCompiler({ cpp: true });
  const { decodeFile } = await import('../editor/file-types.js');
  const keys = [];
  const failed = [];
  for (const game of workerData) {
    // As the editor reads them, or the keys would differ.
    const files = new Map(game.files.map((f) => [f, decodeFile(f, new Uint8Array(readFileSync(join(game.root, f))))]));
    const text = new Map([...files].filter(([, d]) => typeof d === 'string'));
    const built = compiler.build(text, { checks: true });
    if (!built.ok) { failed.push(game.id); continue; }
    const key = await prebuiltKey(files, { checks: true });
    writeFileSync(join(OUT, `${key}.wasm`), built.wasm);
    keys.push(key);
  }
  parentPort.postMessage({ keys, failed });
}
