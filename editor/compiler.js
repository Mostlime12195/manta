// The page's side of the compiler (toolchain/worker.js).
import { computed, reactive, shallowRef } from 'vue';
import { comparePaths, config, files, onFiles, tabs } from './project.js';
import { settings } from './settings.js';

export const compiler = reactive({ state: 'idle', got: 0, total: 0, error: '' }); // idle | loading | ready | failed

let worker = null;
let nextId = 0;
const waiting = new Map();
let changed = new Set();
let reset = true;

function start() {
  worker = new Worker(new URL('../toolchain/worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.progress) {
      Object.assign(compiler, { got: data.progress.got, total: data.progress.total });
      return;
    }
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  worker.onerror = (e) => {
    // The worker is gone: start again next time.
    for (const job of waiting.values()) job.reject(new Error(e.message || 'The compiler stopped.'));
    waiting.clear();
    worker.terminate();
    worker = null;
    reset = true;
    compiler.state = 'failed';
    compiler.error = e.message || 'The compiler stopped.';
  };
}

const post = (type, data = {}) => new Promise((resolve, reject) => {
  const id = ++nextId;
  waiting.set(id, { resolve, reject });
  worker.postMessage({ id, type, ...data });
});

export async function loadCompiler() {
  if (compiler.state === 'ready' || compiler.state === 'loading') return;
  if (!worker) start();
  compiler.state = 'loading';
  compiler.error = '';
  try {
    await post('load', { base: new URL('toolchain/', document.baseURI).href });
    compiler.state = 'ready';
  } catch (e) {
    compiler.state = 'failed';
    compiler.error = e.message;
  }
}

onFiles((path) => { if (path) changed.add(path); else reset = true; });

const readable = (data) => typeof data === 'string' && data.length < 2e6;
function sync() {
  if (!reset && !changed.size) return;
  const list = reset ? [...files.keys()] : [...changed];
  post('sync', { reset, changed: list.filter((p) => readable(files.get(p))).map((p) => [p, files.get(p)]), removed: list.filter((p) => !readable(files.get(p))) });
  changed = new Set();
  reset = false;
}

function options() {
  const c = config.value;
  const out = { checks: settings.checks };
  for (const key of ['optimize', 'cStandard', 'cppStandard', 'defines', 'warnings', 'sources']) if (c[key] !== undefined) out[key] = c[key];
  return out;
}

async function call(type, data = {}) {
  if (!worker || compiler.state !== 'ready') await loadCompiler();
  if (compiler.state === 'loading') await new Promise((resolve) => { const t = setInterval(() => { if (compiler.state !== 'loading') { clearInterval(t); resolve(); } }, 50); });
  if (compiler.state !== 'ready') throw new Error(compiler.error || 'The compiler is not loaded.');
  sync();
  return post(type, { options: options(), ...data });
}

export const build = () => call('build');
export const buildForExport = () => call('export');
export const complete = (path, line, column) => call('complete', { path, line, column });
export const symbolize = (offsets) => call('symbolize', { offsets });
export const buildOptions = options;

// ---------------------------------------------------------------------------
// Problems: what the last build and the checks while typing found

export const problems = shallowRef([]);
export const problemCounts = computed(() => ({
  errors: problems.value.filter((p) => p.severity === 'error').length,
  warnings: problems.value.filter((p) => p.severity === 'warning').length,
}));
export const problemsByFile = computed(() => {
  const map = new Map();
  for (const p of problems.value) {
    if (!map.has(p.path)) map.set(p.path, []);
    map.get(p.path).push(p);
  }
  return map;
});

const place = (p) => `${p.path}:${p.line}:${p.column}:${p.message}`;
export function setProblems(list) {
  const seen = new Set();
  problems.value = list
    .filter((p) => !seen.has(place(p)) && seen.add(place(p)))
    .sort((a, b) => (a.severity !== b.severity ? (a.severity === 'error' ? -1 : 1) : 0) || comparePaths(a.path, b.path) || a.line - b.line || a.column - b.column);
}

/** Checks a file and shows what's wrong with it, without running anything. */
export async function check(path) {
  if (compiler.state !== 'ready' || !files.has(path)) return;
  let found;
  try { found = await call('check', { path }); } catch { return; }
  if (!found) return; // a newer check is on its way
  // A header by itself lacks what the files that include it have.
  setProblems([...problems.value.filter((p) => p.path !== path && !found.some((f) => f.path === p.path)), ...found]);
}

let checkTimer = 0;
export function checkSoon(path, delay = 300) {
  clearTimeout(checkTimer);
  if (settings.liveCheck) checkTimer = setTimeout(() => check(path), delay);
}
onFiles((path, data) => {
  if (!path) { setProblems([]); return; }
  if (data === null) setProblems(problems.value.filter((p) => p.path !== path));
  else if (path === tabs.active) checkSoon(path);
});
