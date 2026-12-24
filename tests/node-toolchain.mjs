// Makes a Compiler in Node from build/, for the tests.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

export const ROOT = new URL('..', import.meta.url);
const built = (path) => new URL(`build/${path}`, ROOT);
const gunzip = (path) => gunzipSync(readFileSync(built(path)));

export async function createCompiler({ cpp = false } = {}) {
  if (!existsSync(built('toolchain/llvm.js'))) throw new Error('Run build.py first.');
  // compiler.js imports ./llvm.js, which is in build/.
  const { registerHooks } = await import('node:module');
  registerHooks({ resolve: (name, context, next) => next(name === './llvm.js' ? built('toolchain/llvm.js').href : name, context) });
  const { Compiler } = await import('../toolchain/compiler.js');
  const { readPack } = await import('../toolchain/pack.js');
  const modules = {};
  await Promise.all(['', '2', '3', '4'].map(async (n) => { modules[`llvm.core${n}.wasm`] = await WebAssembly.compile(gunzip(`toolchain/llvm.core${n}.wasm.gz`)); }));
  const compiler = new Compiler({ modules, symbols: JSON.parse(readFileSync(built('engine/symbols.json'), 'utf8')) });
  const pack = (name) => { const b = gunzip(`toolchain/${name}`); return readPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  compiler.addPack(pack('c.pack'));
  if (cpp) compiler.addPack(pack('cxx.pack'));
  return compiler;
}
