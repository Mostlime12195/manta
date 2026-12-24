// A C and C++ compiler for raylib games: clang and lld, both running as
// WebAssembly. Used by worker.js in the browser and by the tests in Node.
//
// A game is compiled to a WebAssembly module that links to the engine
// (engine.wasm: raylib and the C library) when it starts, the way a program
// uses a shared library. So there's little to link, and the engine is
// compiled once.

import { Directory, Environment, Exit, File, instantiate } from './llvm.js';
import { guardLoops } from './loop-guard.js';

export const isCpp = (path) => /\.(cpp|cc|cxx|c\+\+|C)$/.test(path);
export const isSource = (path) => /\.c$/.test(path) || isCpp(path);
export const isHeader = (path) => /\.(h|hh|hpp|hxx|h\+\+|inl|inc|ipp|tpp)$/i.test(path);

export const DEFAULTS = {
  optimize: 2, // 0 to 3
  checks: true, // stop at null pointers, report array indexes that are out of bounds
  guard: true, // loops that never end can't freeze the page
  cStandard: 'gnu17',
  cppStandard: 'gnu++20',
  defines: [], // "NAME" or "NAME=value"
  warnings: 'default', // none | default | all
  sources: null, // the files to compile (default: every C and C++ file)
};

const CHECKS = 'null,array-bounds,integer-divide-by-zero,return,unreachable,vla-bound';

// What raylib code commonly does on purpose.
const QUIET = ['-Wno-missing-braces', '-Wno-unused-value', '-Wno-pointer-sign', '-Wno-unknown-pragmas', '-Wno-missing-field-initializers'];

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytesOf = (data) => (typeof data === 'string' ? encoder.encode(data) : data);
const textOf = (data) => (typeof data === 'string' ? data : decoder.decode(data));

export class Compiler {
  /** modules: {'llvm.core.wasm': WebAssembly.Module, ...}. symbols: the names that the engine has. */
  constructor({ modules, symbols }) {
    this.modules = modules;
    this.symbols = new Set(symbols);
    this.system = new Directory({}); // usr/
    this.hasCpp = false;
    this.objects = new Map(); // path -> {flags, inputs, bytes, diagnostics}
    this.last = null; // the last build, for symbolize()
  }

  /** Adds a pack's files (pack.js) to what clang can read. */
  addPack(files) {
    for (const [path, data] of files) {
      if (!path.startsWith('usr/')) throw new Error(`Unexpected file in a pack: ${path}`);
      this.system.traverse(path.slice(4), { create: new File(data) });
    }
    if (files.has('usr/include/c++/v1/vector')) this.hasCpp = true;
  }

  needsCpp(files) {
    return !this.hasCpp && [...files.keys()].some(isCpp);
  }

  /** Runs clang or wasm-ld. files: {path: File | Directory}. */
  run(args, files) {
    const env = new Environment();
    env.args = ['llvm', ...args];
    env.root = new Directory({ ...files, usr: this.system, tmp: new Directory({}) });
    const out = [];
    const err = [];
    env.stdout = (b) => { if (b) out.push(b.slice()); };
    env.stderr = (b) => { if (b) err.push(b.slice()); };
    const { run } = instantiate((name) => this.modules[name], { runtime: env.exports }, (m, i) => new WebAssembly.Instance(m, i));
    let code = 0;
    try {
      run.run();
    } catch (e) {
      if (!(e instanceof Exit)) throw e;
      code = e.code;
    }
    return { code, stdout: join(out), stderr: join(err), root: env.root };
  }

  /** The project's files as clang sees them. */
  tree(files) {
    const root = new Directory({});
    for (const [path, data] of files) {
      if (!isSource(path) && !isHeader(path) && typeof data !== 'string') continue;
      root.traverse(path, { create: new File(bytesOf(this.replaceRaylib(path, data))) });
    }
    return root.files;
  }

  /** A project's own copy of raylib's headers gives way to the engine's: they have to match. */
  replaceRaylib(path, data) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (!/^(raylib|raymath|rlgl)\.h$/.test(name)) return data;
    if (!/#define (RAYLIB_H|RAYMATH_H|RLGL_H)\b/.test(textOf(data))) return data;
    return this.system.files.include.files[name].data;
  }

  flags(path, files, options) {
    const cpp = isCpp(path) || (isHeader(path) && [...files.keys()].some(isCpp));
    const dirs = new Set(['.', 'include', 'src']);
    for (const p of files.keys()) if (isHeader(p) && p.includes('/')) dirs.add(p.slice(0, p.lastIndexOf('/')));
    return [
      'clang', '-cc1', '-triple', 'wasm32-unknown-emscripten',
      '-main-file-name', path, '-mrelocation-model', 'pic', '-pic-level', '2', '-mframe-pointer=none',
      '-ffp-contract=on', '-fvisibility=hidden', '-fgnuc-version=4.2.1', '-ferror-limit', '50',
      '-target-feature', '+simd128',
      '-mllvm', '-wasm-enable-sjlj', '-target-feature', '+exception-handling', '-exception-model=wasm', '-mllvm', '-wasm-use-legacy-eh=false',
      '-resource-dir', '/usr/lib/clang', '-isysroot', '/',
      ...[...dirs].flatMap((d) => ['-I', d]),
      ...(cpp ? ['-internal-isystem', '/usr/include/c++/v1'] : []),
      '-internal-isystem', '/usr/lib/clang/include', '-internal-isystem', '/usr/compat', '-internal-isystem', '/usr/include',
      '-D', 'PLATFORM_WEB', '-D', 'MANTA', '-D', '_GNU_SOURCE',
      ...options.defines.flatMap((d) => ['-D', d]),
      ...(cpp
        ? [`-std=${options.cppStandard}`, '-fcxx-exceptions', '-fexceptions', '-mllvm', '-wasm-enable-eh', '-fdeprecated-macro']
        : [`-std=${options.cStandard}`]),
      ...(options.warnings === 'none' ? ['-w'] : ['-Wall', ...(options.warnings === 'all' ? ['-Wextra'] : []), ...QUIET]),
      '-fdiagnostics-print-source-range-info', '-fdiagnostics-parseable-fixits',
      '-x', cpp ? 'c++' : 'c',
    ];
  }

  /**
   * Compiles and links a project. files: Map of path to text or bytes.
   * Resolves with {ok, wasm, diagnostics, ms, compiled}.
   */
  build(files, opts = {}) {
    const start = performance.now();
    const options = { ...DEFAULTS, ...opts };
    const fail = (diagnostics) => ({ ok: false, wasm: null, diagnostics, ms: performance.now() - start, compiled: 0 });
    let sources = [...files.keys()].filter(isSource);
    if (options.sources?.length) {
      const wanted = options.sources;
      const missing = wanted.find((s) => !s.includes('*') && !files.has(s));
      if (missing) return fail([problem('error', `manta.json lists “${missing}”, which is not in the project.`, 'manta.json')]);
      sources = sources.filter((s) => wanted.some((w) => matches(w, s)));
    }
    if (!sources.length) return fail([problem('error', 'There is no C or C++ file to compile. Create main.c to start.')]);

    const tree = this.tree(files);
    const diagnostics = [];
    const objects = new Map();
    let compiled = 0;
    const codegen = [
      `-O${options.optimize}`, ...(options.optimize > 1 ? ['-vectorize-loops', '-vectorize-slp'] : []),
      '-debug-info-kind=line-tables-only', '-dwarf-version=4', '-debugger-tuning=gdb', '-fdebug-compilation-dir=/',
      ...(options.checks ? [`-fsanitize=${CHECKS}`, `-fsanitize-recover=${CHECKS.replace(',return,unreachable', '')}`] : []),
    ];
    for (const path of sources) {
      const args = [...this.flags(path, files, options), ...codegen];
      const key = args.join(' ');
      const old = this.objects.get(path);
      let object = old && old.key === key && old.inputs.every(([p, data]) => files.get(p) === data) ? old : null;
      if (!object) {
        compiled++;
        const r = this.run([...args, '-emit-obj', '-dependency-file', 'tmp/deps.d', '-MT', 'x', '-o', 'tmp/out.o', path], tree);
        const temp = r.root.files.tmp.files;
        object = {
          key,
          diagnostics: parseDiagnostics(r.stderr),
          inputs: dependencies(temp['deps.d']).concat(path).filter((p) => files.has(p)).map((p) => [p, files.get(p)]),
          bytes: r.code === 0 ? temp['out.o']?.data : null,
        };
        if (!object.bytes && !object.diagnostics.some((d) => d.severity === 'error')) {
          object.diagnostics.push(problem('error', r.stderr.trim() || 'clang stopped without saying why.', path));
        }
        if (object.bytes) this.objects.set(path, object);
        else this.objects.delete(path);
      }
      objects.set(path, object);
    }
    // A file that another one includes (#include "enemies.c") is part of that one.
    const included = new Set();
    for (const [path, o] of objects) for (const [p] of o.inputs) if (p !== path && isSource(p)) included.add(p);
    for (const path of included) if (!options.sources?.includes(path)) objects.delete(path);

    const seen = new Set();
    for (const o of objects.values()) {
      for (const d of o.diagnostics) {
        const id = `${d.path}:${d.line}:${d.column}:${d.message}`;
        if (!seen.has(id)) { seen.add(id); diagnostics.push(d); }
      }
    }
    if ([...objects.values()].some((o) => !o.bytes)) return { ...fail(diagnostics), compiled };

    const linked = this.link(objects, files, options);
    diagnostics.push(...linked.diagnostics);
    if (!linked.wasm) return { ...fail(diagnostics), compiled };
    const guarded = options.guard ? guardLoops(linked.wasm) : { wasm: linked.wasm, original: (x) => x };
    this.last = { wasm: linked.wasm, original: guarded.original };
    return { ok: true, wasm: guarded.wasm, diagnostics, ms: performance.now() - start, compiled };
  }

  link(objects, files, options) {
    const inputs = {};
    const names = [];
    let i = 0;
    for (const [path, o] of objects) {
      const name = `${i++}-${path.replace(/[^\w.]/g, '_')}.o`;
      inputs[name] = new File(o.bytes);
      names.push([name, path]);
    }
    const cpp = [...objects.keys()].some(isCpp);
    const r = this.run([
      'wasm-ld', '-shared', '-Bdynamic', '--experimental-pic', '--no-export-dynamic', '--unresolved-symbols=import-dynamic', '--gc-sections',
      ...(options.strip ? ['--strip-debug'] : []), `-O${options.optimize > 1 ? 2 : 0}`,
      '--export=__wasm_call_ctors',
      ...['main', '__main_argc_argv', '__cpp_exception', '__start_em_asm', '__stop_em_asm', '__start_em_js', '__stop_em_js', ...(options.guard ? ['__manta_loop'] : [])].map((s) => `--export-if-defined=${s}`),
      '-o', 'game.wasm', ...names.map(([n]) => n), ...(options.guard ? ['usr/lib/guard.o'] : []), 'usr/lib/setjmp.o',
      ...(cpp ? ['--wrap=_Unwind_RaiseException', '--export-if-defined=manta_exception_text', 'usr/lib/exceptions.o', 'usr/lib/libc++.a', 'usr/lib/libc++abi.a', 'usr/lib/libunwind.a'] : []),
    ], inputs);
    const wasm = r.root.files['game.wasm']?.data;
    if (r.code !== 0 || !wasm) return { wasm: null, diagnostics: parseLinkErrors(r.stderr, names, files) };

    // Check what the game needs from the engine: a missing function would
    // only fail when it's called.
    const module = new WebAssembly.Module(wasm);
    const own = new Set(WebAssembly.Module.exports(module).map((e) => e.name));
    if (!own.has('main') && !own.has('__main_argc_argv')) {
      return { wasm: null, diagnostics: [problem('error', 'There is no main() function. A game starts there: int main(void) { ... }', [...objects.keys()][0])] };
    }
    const missing = new Set();
    for (const { module: from, name } of WebAssembly.Module.imports(module)) {
      if (from === 'env' && /^__(memory|table)_base$/.test(name)) continue;
      if (!own.has(name) && !this.symbols.has(name)) missing.add(name);
    }
    const diagnostics = [];
    for (const name of missing) {
      const readable = demangle(name);
      diagnostics.push({
        ...problem('error', `“${readable}” is used, but no file in the project has it${/^gui[A-Z]|^Gui[A-Z]/.test(name) ? '. raygui needs #define RAYGUI_IMPLEMENTATION before #include "raygui.h"' : ', and neither has raylib'}.`),
        ...findUse(readable, objects.keys(), files),
      });
    }
    return { wasm: missing.size ? null : wasm.slice(), diagnostics };
  }

  /** The errors and warnings of one file, without making code. */
  check(files, path, opts = {}) {
    const options = { ...DEFAULTS, ...opts };
    const r = this.run([...this.flags(path, files, options), '-fsyntax-only', path], this.tree(files));
    return parseDiagnostics(r.stderr);
  }

  /** What can go at a place in a file: [{name, label, type, detail, insert, doc, kind}]. line and column count from 1. */
  complete(files, path, line, column, opts = {}) {
    const options = { ...DEFAULTS, ...opts, warnings: 'none' };
    const r = this.run([
      ...this.flags(path, files, options), '-fsyntax-only', '-code-completion-macros', '-code-completion-patterns', '-code-completion-brief-comments',
      '-fparse-all-comments', `-code-completion-at=${path}:${line}:${column}`, path,
    ], this.tree(files));
    return parseCompletions(r.stdout);
  }

  /**
   * Where offsets in the last build's module are in its source:
   * [{function, path, line, column} | null].
   */
  symbolize(offsets) {
    if (!this.last || !offsets.length) return offsets.map(() => null);
    // The debug information counts from the start of the code.
    const code = codeStart(this.last.wasm);
    const r = this.run(['symbolizer', '--obj=game.wasm', '--output-style=JSON', '--functions=linkage', '--demangle', ...offsets.map((o) => `0x${Math.max(0, this.last.original(o) - code).toString(16)}`)],
      { 'game.wasm': new File(this.last.wasm) });
    try {
      return JSON.parse(r.stdout).map((result) => {
        const frame = result.Symbol?.[0];
        if (!frame?.Line || /^\/?emsdk\//.test(frame.FileName)) return null; // the C++ library
        return { function: frame.FunctionName, path: frame.FileName.replace(/^\/+(\.\/)?/, ''), line: frame.Line, column: frame.Column };
      });
    } catch {
      return offsets.map(() => null);
    }
  }
}

/** Where the contents of a module's code section start. */
function codeStart(wasm) {
  let at = 8;
  const number = () => { let n = 0; for (let shift = 0; ; shift += 7) { const b = wasm[at++]; n |= (b & 127) << shift; if (b < 128) return n >>> 0; } };
  while (at < wasm.length) {
    const id = wasm[at++];
    const size = number();
    if (id === 10) return at;
    at += size;
  }
  return 0;
}

function join(chunks) {
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return decoder.decode(all);
}

function problem(severity, message, path = '', line = 0, column = 0) {
  return { severity, message, path, line, column, ranges: [], fixes: [], notes: [], flag: '' };
}

function matches(pattern, path) {
  if (!pattern.includes('*')) return pattern === path;
  const re = pattern.split(/(\*\*\/?|\*)/).map((s) => (s === '*' ? '[^/]*' : s.startsWith('**') ? '.*' : s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('');
  return new RegExp(`^${re}$`).test(path);
}

const cleanPath = (p) => p.replace(/^(\.\/)+/, '');

function dependencies(file) {
  if (!file) return [];
  return decoder.decode(file.data).replace(/^x:/, '').replace(/\\\n/g, ' ').trim()
    .split(/(?<!\\)\s+/).map((p) => cleanPath(p.replace(/\\ /g, ' '))).filter((p) => p && !p.startsWith('/'));
}

/** clang's messages as data. Notes go with the message they explain. */
export function parseDiagnostics(text) {
  const list = [];
  for (const l of text.split('\n')) {
    const fix = /^fix-it:"(.*)":\{(\d+):(\d+)-(\d+):(\d+)\}:"(.*)"$/.exec(l);
    if (fix) {
      const last = list.at(-1);
      const target = last?.notes.at(-1) || last;
      target?.fixes.push({ path: cleanPath(fix[1]), from: [+fix[2], +fix[3]], to: [+fix[4], +fix[5]], text: unescape(fix[6]) });
      continue;
    }
    const m = /^(.*?):(\d+):(\d+):((?:\{[^}]*\})*):? ?(fatal error|error|warning|note|remark): (.*)$/.exec(l);
    if (!m) {
      const plain = /^(fatal error|error|warning): (.*)$/.exec(l);
      if (plain) list.push(problem(plain[1] === 'warning' ? 'warning' : 'error', plain[2]));
      continue;
    }
    const [, path, line, column, ranges, kind, rest] = m;
    const flag = / \[(-W[^\]]+)\]$/.exec(rest);
    const d = problem(kind === 'warning' || kind === 'remark' ? 'warning' : kind === 'note' ? 'note' : 'error', flag ? rest.slice(0, flag.index) : rest, cleanPath(path), +line, +column);
    d.flag = flag ? flag[1] : '';
    d.ranges = [...ranges.matchAll(/\{(\d+):(\d+)-(\d+):(\d+)\}/g)].map((r) => ({ from: [+r[1], +r[2]], to: [+r[3], +r[4]] }));
    if (kind === 'note' && list.length) list.at(-1).notes.push(d);
    else list.push(d);
  }
  return list;
}

const unescape = (s) => s.replace(/\\(n|t|"|\\|[0-7]{3})/g, (_, c) => ({ n: '\n', t: '\t', '"': '"', '\\': '\\' })[c] ?? String.fromCharCode(parseInt(c, 8)));

function parseLinkErrors(text, names, files) {
  const real = new Map(names);
  const list = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:wasm-ld: )?error: (.*)$/.exec(lines[i]);
    if (!m) continue;
    const dup = /^duplicate symbol: (.*)$/.exec(m[1]);
    if (dup) {
      if (/^__(original_main|main_void|main_argc_argv)$/.test(dup[1])) continue; // main() again
      const where = [lines[i + 1], lines[i + 2]].map((l) => real.get(/>>> defined in (?:.*\/)?(\S+)/.exec(l || '')?.[1]));
      const both = where.filter(Boolean);
      const at = both[1] ? findUse(dup[1], [both[1]], files) : {};
      list.push({ ...problem('error', dup[1] === 'main'
        ? `Two files have a main() function: ${both.join(' and ')}. A project has one. To choose the files to compile, list them under "sources" in manta.json.`
        : `“${dup[1]}” is defined twice: in ${both.join(' and ')}. If it's in a header, put static in front of it, or only declare it there.`), ...at });
    } else {
      list.push(problem('error', m[1].replace(/\d+-([\w.]+)\.o/g, (all) => real.get(all) || all)));
    }
  }
  if (!list.length) list.push(problem('error', text.trim() || 'The linker stopped without saying why.'));
  return list;
}

/** The first place where a name is used, for errors that come without one. */
function findUse(name, paths, files) {
  const base = name.replace(/\(.*$/s, '').split('::').at(-1);
  const re = new RegExp(`\\b${base.replace(/[^\w]/g, '\\$&')}\\b`);
  let declared = null;
  for (const path of paths) {
    const lines = textOf(files.get(path) ?? '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const code = lines[i].replace(/\/\/.*$/, '');
      const at = code.search(re);
      if (at < 0) continue;
      const place = { path, line: i + 1, column: at + 1, ranges: [{ from: [i + 1, at + 1], to: [i + 1, at + 1 + base.length] }] };
      if (/^\s/.test(code)) return place; // inside something: a use, not the declaration
      declared ??= place;
    }
  }
  return declared || {};
}

/** Enough of the C++ name rules to show which function is missing: _ZN5World4stepEf -> World::step(). */
function demangle(name) {
  if (!name.startsWith('_Z')) return name;
  let at = name[2] === 'N' ? 3 : 2;
  while (/[KVr]/.test(name[at])) at++;
  const parts = [];
  for (;;) {
    const m = /^(\d+)/.exec(name.slice(at));
    if (!m) break;
    at += m[1].length;
    parts.push(name.slice(at, at + +m[1]));
    at += +m[1];
  }
  if (/^[CD]\d/.test(name.slice(at)) && parts.length) parts.push((name[at] === 'D' ? '~' : '') + parts.at(-1));
  return parts.length ? `${parts.join('::')}()` : name;
}

/** clang's completion lines as data. */
export function parseCompletions(text) {
  const items = [];
  const seen = new Map();
  for (const l of text.split('\n')) {
    const over = /^OVERLOAD: (.*)$/.exec(l);
    if (over) {
      items.push({ kind: 'overload', ...readChunks(over[1].split(' : ')[0]) });
      continue;
    }
    const m = /^COMPLETION: (.*?)(?: \((?:Hidden|InBase|Inaccessible)[^)]*\))?(?: : (.*))?$/.exec(l);
    if (!m) continue;
    let [, name, rest = ''] = m;
    let doc = '';
    const comment = rest.lastIndexOf(' : ');
    if (comment >= 0) { doc = rest.slice(comment + 3); rest = rest.slice(0, comment); }
    if (name === 'Pattern') {
      const c = readChunks(rest);
      items.push({ ...c, kind: 'snippet', name: c.label.replace(/[^\w#].*$/s, '') || c.label, doc });
      continue;
    }
    if (name.startsWith('__') || /^_[A-Z]/.test(name)) continue;
    const c = readChunks(rest || name);
    const kind = c.isCall ? 'function' : /^[A-Z][A-Z0-9_]*$/.test(name) ? 'constant' : c.type ? 'variable' : 'type';
    const same = seen.get(name);
    if (same) { same.overloads = (same.overloads || 1) + 1; continue; }
    const item = { ...c, name, doc, kind };
    seen.set(name, item);
    items.push(item);
  }
  return items;
}

/** [#int#]Add(<#int a#>, <#int b#>): the type, the text and what to insert. */
function readChunks(s) {
  let type = '';
  let label = '';
  let insert = '';
  let current = -1;
  const params = [];
  const re = /\[#(.*?)#\]|<#(.*?)#>|<\*(.*?)\*>|\{#(.*?)#\}|([^[<{]+|[[<{])/gs;
  for (const m of s.matchAll(re)) {
    if (m[1] !== undefined) { if (!label) type = m[1]; else label += ` ${m[1]}`; }
    else if (m[2] !== undefined || m[3] !== undefined) {
      const p = m[2] ?? m[3];
      if (m[3] !== undefined) current = params.length;
      params.push(p);
      label += p;
      insert += `\${${p.replace(/[{}$\\]/g, '')}}`;
    } else if (m[4] !== undefined) label += `[${m[4].replace(/<#|#>/g, '')}]`;
    else { label += m[5]; insert += m[5]; }
  }
  return { type, label, insert, params, current, isCall: /^[\w:~]+\(/.test(label) };
}
