// All tests: node tests/run.mjs [name ...]
// They need build/ and dist/ (python3 build.py). "examples" also needs
// raylib's source, which build.py puts in build/raylib.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const TESTS = {
  runtime: [path('runtime.mjs')],
  starters: [path('starters.mjs')],
  editor: [path('editor.mjs')],
  examples: [path('examples.mjs'), path('../build/raylib'), '--pages', '6'],
};
const names = process.argv.slice(2);
const results = await Promise.all(Object.entries(TESTS).filter(([n]) => !names.length || names.includes(n)).map(([name, args]) => new Promise((resolve) => {
  const child = spawn(process.execPath, args);
  let text = '';
  child.stdout.on('data', (d) => { text += d; });
  child.stderr.on('data', (d) => { text += d; });
  child.on('close', (code) => {
    console.log(`\n== ${name}: ${code ? 'FAILED' : 'ok'}\n${text.trimEnd()}`);
    resolve(code);
  });
})));
process.exit(results.some(Boolean) ? 1 : 0);
