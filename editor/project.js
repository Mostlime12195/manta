// The open project: its files, its tabs, and saving them.
//
// Everything saves itself: a change is in the browser's database a moment
// later. The asset tools are the exception, as they make a second file (.wav)
// when they save.

import { computed, reactive, shallowReactive } from 'vue';
import { getProject, listProjects, readFiles, saveProject } from './db.js';
import { baseName, isCode } from './file-types.js';
import { toast } from './ui.js';

export const project = shallowReactive({ id: '', name: '', created: 0, modified: 0, from: '', open: false });
export const files = shallowReactive(new Map()); // path -> string or Uint8Array
export const tabs = reactive({ list: [], active: '', dirty: {} }); // dirty: unsaved in an asset tool

export const paths = computed(() => [...files.keys()].sort(comparePaths));
export function comparePaths(a, b) { return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }); }

/** manta.json: {title, sources, defines, optimize, cStandard, cppStandard, warnings}. */
export const config = computed(() => {
  try { return JSON.parse(files.get('manta.json') || '{}') || {}; } catch { return {}; }
});
export function setConfig(changes) {
  const next = { ...config.value, ...changes };
  for (const [k, v] of Object.entries(next)) if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete next[k];
  if (Object.keys(next).length) writeFile('manta.json', `${JSON.stringify(next, null, 2)}\n`);
  else if (files.has('manta.json')) removeFiles(['manta.json']);
}

// ---------------------------------------------------------------------------
// Changes

const listeners = new Set();
/** fn(path, data or null, from) for each change. path '' means that another project opened. */
export function onFiles(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const tell = (path, data, from) => { for (const fn of listeners) fn(path, data, from); };

let pending = new Map();
let timer = 0;
function save(path, data) {
  pending.set(path, data);
  project.modified = Date.now();
  timer ||= setTimeout(flush, 400);
}
const record = () => ({ id: project.id, name: project.name, created: project.created, modified: project.modified, from: project.from });

let warned = false;
export async function flush() {
  clearTimeout(timer);
  timer = 0;
  if (!project.open || !pending.size) return;
  const changes = pending;
  pending = new Map();
  try {
    await saveProject(record(), changes);
    warned = false;
  } catch (e) {
    for (const [p, d] of changes) if (!pending.has(p)) pending.set(p, d);
    if (!warned) toast(`The project could not be saved in this browser: ${e.message}. Export it to keep your changes.`, { type: 'error', timeout: 0 });
    warned = true;
  }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

export function writeFile(path, data, from = '') {
  if (files.get(path) === data) return;
  files.set(path, data);
  save(path, data);
  tell(path, data, from);
}

export function removeFiles(list) {
  const kept = new Map();
  for (const path of list) {
    if (!files.has(path)) continue;
    kept.set(path, files.get(path));
    files.delete(path);
    save(path, null);
    closeTab(path);
    tell(path, null, '');
  }
  return kept;
}

/** Renames files: [[from, to]]. */
export function moveFiles(pairs) {
  for (const [from, to] of pairs) {
    if (from === to || !files.has(from)) continue;
    const data = files.get(from);
    files.delete(from);
    files.set(to, data);
    save(from, null);
    save(to, data);
    const i = tabs.list.indexOf(from);
    if (i >= 0) tabs.list[i] = to;
    if (tabs.active === from) tabs.active = to;
    tell(from, null, 'move');
    tell(to, data, 'move');
  }
  keepTabs();
}

/** A name that's free: 'sprite.png', 'sprite-2.png', ... */
export function freeName(path) {
  if (!files.has(path)) return path;
  const [, base, ext] = /^(.*?)(\.[^./]*)?$/.exec(path);
  for (let n = 2; ; n++) if (!files.has(`${base}-${n}${ext || ''}`)) return `${base}-${n}${ext || ''}`;
}

// ---------------------------------------------------------------------------
// Tabs

const tabKey = () => `manta.tabs.${project.id}`;
function keepTabs() {
  try { localStorage.setItem(tabKey(), JSON.stringify({ list: tabs.list, active: tabs.active })); } catch { /* full */ }
}
const history = []; // recently active, the last one last

export function openTab(path) {
  if (!files.has(path)) return false;
  if (!tabs.list.includes(path)) {
    const at = tabs.list.indexOf(tabs.active);
    tabs.list.splice(at < 0 ? tabs.list.length : at + 1, 0, path);
  }
  tabs.active = path;
  const i = history.indexOf(path);
  if (i >= 0) history.splice(i, 1);
  history.push(path);
  keepTabs();
  return true;
}

export function closeTab(path) {
  const i = tabs.list.indexOf(path);
  if (i < 0) return;
  tabs.list.splice(i, 1);
  delete tabs.dirty[path];
  const h = history.indexOf(path);
  if (h >= 0) history.splice(h, 1);
  if (tabs.active === path) tabs.active = history.findLast((p) => tabs.list.includes(p)) || tabs.list[Math.min(i, tabs.list.length - 1)] || '';
  keepTabs();
}

export function stepTab(by) {
  const n = tabs.list.length;
  if (n) openTab(tabs.list[(tabs.list.indexOf(tabs.active) + by + n) % n]);
}

// ---------------------------------------------------------------------------
// Projects

const LAST = 'manta.project';
export const lastProject = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

function show(info, contents) {
  Object.assign(project, { from: '', ...info, open: true });
  files.clear();
  for (const [path, data] of contents) files.set(path, data);
  history.length = 0;
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(tabKey())) || {}; } catch { /* none */ }
  tabs.dirty = {};
  tabs.list = (kept.list || []).filter((p) => files.has(p));
  tabs.active = files.has(kept.active) ? kept.active : tabs.list[0] || '';
  if (!tabs.active) {
    const first = mainFile();
    if (first) openTab(first);
  }
  try { localStorage.setItem(LAST, project.id); } catch { /* blocked */ }
  document.title = `${project.name} - Manta`;
  tell('', null, '');
}

export function mainFile() {
  const code = paths.value.filter(isCode);
  return code.find((p) => /^(src\/)?main\.(c|cpp|cc|cxx)$/.test(p)) || code.find((p) => /\bmain\s*\(/.test(String(files.get(p)))) || code[0] || paths.value[0] || '';
}

export async function openProject(id) {
  await flush();
  const info = await getProject(id);
  if (!info) return false;
  show(info, await readFiles(id));
  return true;
}

/** Makes a project from files and opens it. from: the id of the example or template. */
export async function createProject(name, contents, from = '') {
  await flush();
  const names = new Set((await listProjects()).map((p) => p.name));
  let free = name;
  for (let n = 2; names.has(free); n++) free = `${name} ${n}`;
  const now = Date.now();
  const info = { id: crypto.randomUUID(), name: free, created: now, modified: now, from };
  await saveProject(info, contents);
  // Without this, a browser that's short of space may delete everything.
  navigator.storage?.persist?.().catch(() => {});
  show(info, contents);
}

export async function renameProject(name) {
  project.name = name;
  document.title = `${name} - Manta`;
  await saveProject(record());
}

export const isOpen = (path) => tabs.list.includes(path);
export const tabTitle = (path) => {
  const name = baseName(path);
  const twin = tabs.list.some((p) => p !== path && baseName(p) === name);
  return twin && path.includes('/') ? path.split('/').slice(-2).join('/') : name;
};
