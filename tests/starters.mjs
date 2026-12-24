// Compiles and runs the editor's starters. --shots folder: a picture of each.
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, openPlayer } from './browser.mjs';
import { createCompiler } from './node-toolchain.mjs';

const root = fileURLToPath(new URL('../editor/templates', import.meta.url));
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
if (shots) mkdirSync(shots, { recursive: true });
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

const [compiler, browser] = await Promise.all([createCompiler({ cpp: true }), launch()]);
let failed = 0;
await Promise.all(readdirSync(root).map(async (id) => {
  const files = new Map(walk(join(root, id)).map((p) => [relative(join(root, id), p), readFileSync(p, 'utf8')]));
  const build = compiler.build(files, { warnings: 'all' });
  const problems = build.diagnostics.map((d) => `${d.path}:${d.line}:${d.column}: ${d.severity}: ${d.message}`);
  if (build.ok) {
    const player = await openPlayer(browser);
    await player.run(build.wasm, Object.fromEntries(files));
    await player.page.waitForTimeout(2500);
    if (shots) await player.page.screenshot({ path: join(shots, `${id}.png`) });
    for (const e of await player.events()) if (e.type === 'crash' || e.type === 'exit') problems.push(`${e.type}: ${e.message || e.code}`);
    for (const l of await player.log()) if (/warning|error/.test(l.level)) problems.push(l.text);
    await player.close();
  }
  if (problems.length) failed++;
  console.log(`${id}: ${problems.length ? `\n  ${problems.join('\n  ')}` : `ok, ${Math.round(build.ms)} ms, ${build.wasm.length} bytes`}`);
}));
await browser.close();
process.exit(failed ? 1 : 0);
