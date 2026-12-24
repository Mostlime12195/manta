// Turns @yowasp/clang's bundle (clang and lld as WebAssembly) into llvm.js,
// a module that exports its parts: the virtual file system, the WASI
// environment and the function that instantiates LLVM. The bundle's own API
// copies every header on each run and loads WASI's headers, which Manta
// doesn't use.
//
// usage: node llvm-patch.mjs <bundle.js> <out.js>
import { readFileSync, writeFileSync } from 'node:fs';

const [, , from, to] = process.argv;
const src = readFileSync(from, 'utf8');

function between(start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`@yowasp/clang's bundle changed: “${a < 0 ? start : end}” is not in it`);
  return src.slice(a, b);
}

let runtime = between('// node_modules/@yowasp/runtime/lib/wasi-virt.js', 'function directoryFromTree(');
const environment = between('var Environment = class {', 'function lineBuffered');
// It would fetch the modules from next to itself, and Vite would copy them there.
const loads = 'getCoreModule = (name) => fetchCompile(new URL(`./${name}`, import.meta.url))';
const instantiate = between('function instantiate(getCoreModule', 'var llvm = new Application(').replace(loads, "throw new Error('getCoreModule is missing')");
if (instantiate.includes('import.meta.url')) throw new Error("@yowasp/clang's bundle changed: instantiate is different");

// Writing a file in pieces copied the whole file for each piece. Grow the
// buffer by doubling instead.
const slowWrite = `    const newData = new Uint8Array(Math.max(this.file.data.length, offset + contents.length));
    newData.set(this.file.data);
    newData.subarray(offset).set(contents);
    this.file.data = newData;`;
if (!runtime.includes(slowWrite)) throw new Error("@yowasp/clang's bundle changed: WriteStream.write is different");
runtime = runtime.replace(slowWrite, `    const end = offset + contents.length;
    const old = this.file.data;
    if (end > old.length) {
      let room = old.buffer;
      if (old.byteOffset !== 0 || room.byteLength < end || this.file.room !== room) {
        room = new ArrayBuffer(Math.max(end * 2, 65536));
        new Uint8Array(room).set(old);
        this.file.room = room;
      }
      this.file.data = new Uint8Array(room, 0, end);
    }
    this.file.data.set(contents, offset);`);

writeFileSync(to, `// Made by toolchain/llvm-patch.mjs from @yowasp/clang (ISC and Apache 2.0 licenses).
${runtime}
${environment}
${instantiate}
export { Directory, Environment, Exit, File, instantiate };
`);
