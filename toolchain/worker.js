// The compiler in a worker, so that the page never waits for it.
//
// In:  {id, type, ...}. Out: {id, result} or {id, error}, and {progress}
// while the compiler downloads (22 MB, once: the browser keeps it).
//
//   load                                  {base}
//   sync     {reset, changed, removed}    the project's files, as text
//   build    {options}                    {ok, module, diagnostics, ms, compiled}
//   export   {options}                    {ok, wasm, diagnostics}
//   check    {path, options}              [diagnostic]
//   complete {path, line, column, options}
//   symbolize {offsets}

import { Compiler } from './compiler.js';
import { readPack } from './pack.js';

let base = '';
let manifest = null;
let compiler = null;
let loading = null;
let cppLoading = null;
const files = new Map();

const download = { got: 0, total: 0 };
let lastReport = 0;
function report(done = false) {
  const now = performance.now();
  if (!done && now - lastReport < 60) return;
  lastReport = now;
  postMessage({ progress: { got: download.got, total: download.total, done } });
}

/** A gzipped file of the toolchain, unpacked. It's kept in the browser until a version with other contents comes out. */
async function get(name, headers) {
  const { hash, size } = manifest[name];
  const url = `${base}${name}?v=${hash}`;
  let cache = null;
  try { cache = await caches.open('manta-toolchain'); } catch { /* private window, or not https */ }
  const kept = await cache?.match(url);
  if (kept) return new Response(kept.body.pipeThrough(new DecompressionStream('gzip')), { headers });
  download.total += size;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name} could not be downloaded (${res.status}).`);
  const parts = [];
  for await (const part of res.body) {
    parts.push(part);
    download.got += part.length;
    report();
  }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  const zipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!zipped) return new Response(bytes, { headers }); // the server sent it with Content-Encoding: gzip
  try {
    // Older versions of this file aren't needed anymore.
    for (const old of (await cache?.keys()) || []) if (old.url.split('?')[0] === new URL(url, location.href).href.split('?')[0]) await cache.delete(old);
    await cache?.put(url, new Response(bytes));
  } catch { /* no room: it's downloaded again next time */ }
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')), { headers });
}

const WASM = { 'Content-Type': 'application/wasm' };

function load() {
  loading ??= (async () => {
    manifest = await (await fetch(`${base}manifest.json`, { cache: 'no-cache' })).json();
    const modules = {};
    const [symbols, pack] = await Promise.all([
      fetch(`${base}symbols.json?v=${manifest['symbols.json'].hash}`).then((r) => r.json()),
      get('c.pack').then((r) => r.arrayBuffer()).then(readPack),
      ...['', '2', '3', '4'].map(async (n) => {
        modules[`llvm.core${n}.wasm`] = await WebAssembly.compileStreaming(get(`llvm.core${n}.wasm.gz`, WASM));
      }),
    ]);
    compiler = new Compiler({ modules, symbols });
    compiler.addPack(pack);
    report(true);
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

async function ready() {
  await load();
  if (compiler.needsCpp(files)) {
    cppLoading ??= get('cxx.pack').then((r) => r.arrayBuffer()).then((b) => { compiler.addPack(readPack(b)); report(true); });
    cppLoading.catch(() => { cppLoading = null; });
    await cppLoading;
  }
}

const handlers = {
  async load(m) {
    base = m.base;
    await load();
  },
  sync({ reset, changed, removed = [] }) {
    if (reset) files.clear();
    for (const path of removed) files.delete(path);
    for (const [path, text] of changed) files.set(path, text);
  },
  async build({ options }) {
    await ready();
    const { wasm, ...result } = compiler.build(files, options);
    if (result.ok) result.module = await WebAssembly.compile(wasm);
    result.size = wasm?.length || 0;
    return result;
  },
  async export({ options }) {
    await ready();
    const { ok, wasm, diagnostics } = compiler.build(files, { ...options, strip: true, checks: false });
    return { ok, wasm, diagnostics };
  },
  async check({ path, options }) {
    await ready();
    return files.has(path) ? compiler.check(files, path, options) : [];
  },
  async complete({ path, line, column, options }) {
    await ready();
    return files.has(path) ? compiler.complete(files, path, line, column, options) : [];
  },
  async symbolize({ offsets }) {
    return compiler ? compiler.symbolize(offsets) : [];
  },
};

// One at a time, in order. A check or completion that a newer one follows is skipped.
let queue = Promise.resolve();
const latest = {};
onmessage = ({ data: m }) => {
  if (m.type === 'check' || m.type === 'complete') latest[m.type] = m.id;
  queue = queue.then(async () => {
    try {
      if (latest[m.type] && latest[m.type] !== m.id) { postMessage({ id: m.id, result: null }); return; }
      postMessage({ id: m.id, result: await handlers[m.type](m) });
    } catch (e) {
      postMessage({ id: m.id, error: e.message || String(e) });
    }
  });
};
