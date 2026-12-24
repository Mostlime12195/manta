// What the user can do, shared by the buttons, the menus, the shortcuts and
// the command palette.

import { nextTick } from 'vue';
import {
  BookOpen, Camera, CircleStop, Command as CommandIcon, Crop, Download, FilePlus, FileSearch, FolderOpen, FolderPlus, Hash, Image, Import, Keyboard, Maximize, Music, Pause, Play, RotateCcw, Save, Search, Settings, Share2, SkipForward, SlidersHorizontal, SquareCode, SunMoon, Trash2, Video, Volume2, AudioWaveform, WandSparkles,
} from '@lucide/vue';
import { assetTools } from './assets/index.js';
import { check, checkSoon, compiler, problemsByFile } from './compiler.js';
import { clearConsole } from './console.js';
import { clearSaves, deleteProject, listProjects } from './db.js';
import { lookup } from './docs.js';
import { isMac, pickFiles } from './dom.js';
import { baseName, cleanPath, decodeFile, folderOf, isCode, isHeader, isShader, pathProblem } from './file-types.js';
import { format } from './format.js';
import { fullscreen, game, onGameKey, onReveal, runGame, running, stepFrame, stopGame, takePicture, togglePause, toggleRecording } from './game.js';
import { closeTab, createProject, files, flush, freeName, moveFiles, openProject, openTab, paths, project, removeFiles, renameProject, stepTab, tabs, writeFile } from './project.js';
import { settings } from './settings.js';
import { STARTERS, exampleFiles, examples, starterFiles } from './starters.js';
import { allSymbols, findDefinition, usesOf } from './symbols.js';
import { confirmDialog, openDialog, overlays, promptDialog, showMenu, toast } from './ui.js';

// EditorPane.vue sets these when it's there.
export const editor = { code: null, saveAsset: async () => {} };

// ---------------------------------------------------------------------------
// Getting around

const visited = []; // places to go back to
export async function reveal(path, line = 0, column = 1, length = 0) {
  if (!files.has(path)) return false;
  if (tabs.active && editor.code?.path) {
    const { head } = editor.code.view.state.selection.main;
    visited.push([tabs.active, editor.code.view.state.doc.lineAt(head).number]);
    if (visited.length > 50) visited.shift();
  }
  openTab(path);
  await nextTick();
  if (line) editor.code?.goTo(line, column, length);
  else editor.code?.focus();
  return true;
}
onReveal((path, line, column) => reveal(path, line, column));

export function goBack() {
  const at = visited.pop();
  if (!at) return;
  openTab(at[0]);
  nextTick(() => editor.code?.goTo(at[1]));
}

/** Goes to where a name is defined, or to its documentation. include: the file of an #include. */
export function goToDefinition(name, include = '') {
  if (include) {
    const from = folderOf(tabs.active);
    const path = [cleanPath(`${from}/${include}`), include, ...paths.value.filter((p) => p.endsWith(`/${include}`))].find((p) => files.has(p));
    if (path) reveal(path);
    else if (/^(raylib|raymath|rlgl|raygui)\.h$/.test(include)) showReference('');
    else toast(`${include} is not in the project.`);
    return;
  }
  const own = findDefinition(name, tabs.active);
  if (own) reveal(own.path, own.line, own.column, own.name.length);
  else if (lookup(name)) showReference(name);
  else toast(`There is no definition of ${name} in the project.`);
}

export const reference = { search: null }; // Reference.vue sets it
export async function showReference(name) {
  settings.side = 'reference';
  await nextTick();
  reference.search?.(name);
}

export const searchPanel = { focus: null };
export async function searchFiles(text = '') {
  settings.side = 'search';
  await nextTick();
  searchPanel.focus?.(text || editor.code?.nameAtCursor() || '');
}

export function openPalette(text = '') { overlays.palette = { id: Date.now(), text }; }

// ---------------------------------------------------------------------------
// Files

const exists = (path) => files.has(path) || paths.value.some((p) => p.startsWith(`${path}/`));

export async function newFile(folder = '') {
  const path = await promptDialog({
    title: 'New file', label: 'Name', value: folder ? `${folder}/` : '', placeholder: 'enemy.c', okLabel: 'Create',
    hint: 'A path with / puts it in a folder.', validate: (v) => pathProblem(v, exists),
  });
  if (!path) return;
  const name = /\.[^/]+$/.test(path) ? path : `${path}.c`;
  let text = '';
  if (/\.h$/.test(name)) {
    const guard = baseName(name).toUpperCase().replace(/\W/g, '_');
    text = `#ifndef ${guard}\n#define ${guard}\n\n\n\n#endif\n`;
  } else if (/\.hpp$/.test(name)) text = '#pragma once\n\n';
  else if (/\.fs$/.test(name)) text = '#version 330\n\nin vec2 fragTexCoord;\nin vec4 fragColor;\n\nuniform sampler2D texture0;\nuniform vec4 colDiffuse;\n\nout vec4 finalColor;\n\nvoid main()\n{\n    vec4 texel = texture(texture0, fragTexCoord);\n    finalColor = texel*colDiffuse*fragColor;\n}\n';
  else if (isCode(name)) {
    const header = name.replace(/\.\w+$/, isCode(name) && /\.c$/.test(name) ? '.h' : '.hpp');
    text = files.has(header) ? `#include "${baseName(header)}"\n\n` : '#include "raylib.h"\n\n';
  }
  writeFile(name, text);
  reveal(name);
}

export async function newAsset(tool, folder = null) {
  const { label, folder: usual, ext } = tool.newAsset;
  const at = folder ?? usual;
  const path = await promptDialog({
    title: `New ${label.toLowerCase()}`, label: 'Name', value: freeName(`${at ? `${at}/` : ''}${label.toLowerCase().replace(/\s+/g, '-')}${ext}`), okLabel: 'Create', selectBase: true,
    validate: (v) => pathProblem(v, exists),
  });
  if (!path) return;
  const base = path.endsWith(ext) ? path.slice(0, -ext.length) : path;
  const made = tool.newAsset.create(base);
  for (const [p, data] of Object.entries(made)) writeFile(p, data);
  openTab(base + ext);
}
export { assetTools };

export async function renamePath(path) {
  const folder = !files.has(path);
  const to = await promptDialog({
    title: `Rename ${baseName(path)}`, label: 'New path', value: path, okLabel: 'Rename', selectBase: true,
    validate: (v) => (v === path ? '' : pathProblem(v, exists)),
  });
  if (!to || to === path) return;
  movePaths(folder ? paths.value.filter((p) => p.startsWith(`${path}/`)).map((p) => [p, to + p.slice(path.length)]) : [[path, to]]);
}

/** Moves files, and changes the #includes that name them. */
export function movePaths(pairs) {
  moveFiles(pairs);
  let changed = 0;
  for (const [from, to] of pairs) {
    if (!isHeader(from) || baseName(from) === baseName(to)) continue;
    for (const path of paths.value.filter(isCode)) {
      const text = files.get(path);
      const next = text.replace(/(#\s*include\s*")([^"]+)(")/g, (all, a, name, b) => (name === from || baseName(name) === baseName(from) ? a + (name.includes('/') ? to : baseName(to)) + b : all));
      if (next !== text) { writeFile(path, next); changed++; }
    }
  }
  if (changed) toast(`The #include lines in ${changed} ${changed === 1 ? 'file' : 'files'} were changed too.`);
}

export async function deletePaths(list) {
  const all = paths.value.filter((p) => list.some((x) => p === x || p.startsWith(`${x}/`)));
  if (!all.length) return;
  const kept = removeFiles(all);
  toast(all.length === 1 ? `${baseName(all[0])} was deleted.` : `${all.length} files were deleted.`, { action: { label: 'Undo', run: () => { for (const [p, d] of kept) writeFile(p, d); } } });
}

export function duplicate(path) {
  const to = freeName(path);
  writeFile(to, files.get(path));
  openTab(to);
}

/** Adds files from the computer: [{path, file}] or File objects. */
export async function addFiles(list, folder = '') {
  let replaced = 0;
  const added = [];
  for (const item of list) {
    const file = item.file || item;
    const path = cleanPath(`${folder}/${item.path || file.webkitRelativePath || file.name}`);
    if (!path || /(^|\/)(\.DS_Store|Thumbs\.db)$/.test(path)) continue;
    if (/\.zip$/i.test(path) && list.length === 1) { await importZip(file); return; }
    if (files.has(path)) replaced++;
    writeFile(path, decodeFile(path, new Uint8Array(await file.arrayBuffer())));
    added.push(path);
  }
  if (!added.length) return;
  if (added.length === 1) openTab(added[0]);
  toast(`${added.length === 1 ? `${added[0]} was added` : `${added.length} files were added`}${replaced ? `, ${replaced === 1 ? 'one' : replaced} in place of an older one` : ''}.`);
}
export const pickAndAdd = async (folder = '') => addFiles(await pickFiles(), folder);

export async function importZip(file) {
  const { unzipSync } = await import('fflate');
  let contents;
  try { contents = unzipSync(new Uint8Array(await file.arrayBuffer())); } catch { toast('That is not a zip file.', { type: 'error' }); return; }
  let list = Object.entries(contents).filter(([p]) => !p.endsWith('/') && !/(^|\/)(__MACOSX|\.git|\.DS_Store|node_modules)(\/|$)/.test(p));
  // A folder around everything isn't part of the project.
  const top = list[0]?.[0].split('/')[0];
  if (top && list.every(([p]) => p.startsWith(`${top}/`)) && !list.some(([p]) => p === `${top}/main.c`.slice(top.length + 1))) list = list.map(([p, d]) => [p.slice(top.length + 1), d]);
  if (!list.length) { toast('The zip file is empty.', { type: 'error' }); return; }
  await createProject(file.name.replace(/\.zip$/i, ''), new Map(list.map(([p, d]) => [p, decodeFile(p, d)])));
  toast(`${list.length} files were imported as a new project.`);
}

// ---------------------------------------------------------------------------
// Code

export async function formatFile() {
  const path = tabs.active;
  if (!editor.code?.path || !(isCode(path) || isShader(path))) return;
  try {
    const text = files.get(path);
    const next = await format(text, path);
    if (files.get(path) === text) writeFile(path, next);
  } catch (e) { toast(`The file could not be formatted: ${e.message}`, { type: 'error' }); }
}

export async function renameSymbol(name) {
  if (lookup(name) && !findDefinition(name)) { toast(`${name} is raylib's, so it can't be renamed.`); return; }
  const uses = usesOf(name);
  const where = new Set(uses.map((u) => u.path));
  if (!uses.length) return;
  const to = await promptDialog({
    title: `Rename ${name}`, label: 'New name', value: name, okLabel: 'Rename',
    hint: `${uses.length} ${uses.length === 1 ? 'place' : 'places'} in ${where.size} ${where.size === 1 ? 'file' : 'files'}. Another thing with the same name is renamed too.`,
    validate: (v) => (/^[A-Za-z_]\w*$/.test(v) ? '' : 'A name has letters, digits and _, and doesn\'t start with a digit.'),
  });
  if (!to || to === name) return;
  for (const path of where) {
    let text = files.get(path);
    for (const u of uses.filter((x) => x.path === path).reverse()) text = text.slice(0, u.from) + to + text.slice(u.to);
    writeFile(path, text);
  }
}

export async function save() {
  if (tabs.dirty[tabs.active]) await editor.saveAsset(tabs.active);
  if (settings.formatOnSave) await formatFile();
  await flush();
  if (settings.restartOnSave && (running() || game.state === 'crashed' || game.state === 'failed' || game.state === 'ended')) runGame();
  else checkSoon(tabs.active, 0);
}

// ---------------------------------------------------------------------------
// Projects

export async function newFromStarter(id) {
  const starter = STARTERS.find((s) => s.id === id);
  await createProject(id === 'window' ? 'My game' : starter.name, await starterFiles(id), id);
}
export async function newFromExample(example) {
  const t = toast(`Downloading “${example.title}”…`, { timeout: 0 });
  try {
    await createProject(example.title, await exampleFiles(example, decodeFile), example.id);
  } catch (e) {
    toast(`The example could not be opened: ${e.message}`, { type: 'error' });
    return false;
  } finally { overlays.toasts = overlays.toasts.filter((x) => x !== t); }
  return true;
}
export async function openExampleById(id) {
  const found = (await examples()).find((e) => e.id === id);
  if (!found) { toast(`There is no example called ${id}.`, { type: 'error' }); return false; }
  return newFromExample(found);
}

export async function showProjects(tab = 'projects') {
  const { default: ProjectsDialog } = await import('./components/ProjectsDialog.vue');
  await openDialog({ title: 'Projects', body: ProjectsDialog, props: { start: tab }, className: 'projects-dialog', wide: true, initialFocus: '[aria-selected=true]' });
}
export async function showSettings(tab = 'editor') {
  const { default: SettingsDialog } = await import('./components/SettingsDialog.vue');
  await openDialog({ title: 'Settings', body: SettingsDialog, props: { start: tab }, className: 'settings-dialog', wide: true, initialFocus: '[aria-selected=true]' });
}
export async function showExport() {
  const { default: ExportDialog } = await import('./components/ExportDialog.vue');
  await openDialog({ title: 'Export', body: ExportDialog, className: 'export-dialog' });
}
export async function showShare() {
  const { default: ShareDialog } = await import('./components/ShareDialog.vue');
  await openDialog({ title: 'Share', body: ShareDialog });
}
export async function showAbout() {
  const { default: AboutDialog } = await import('./components/AboutDialog.vue');
  await openDialog({ title: 'About Manta', body: AboutDialog });
}

export async function askRenameProject() {
  const name = await promptDialog({ title: 'Rename project', label: 'Name', value: project.name, okLabel: 'Rename' });
  if (name) renameProject(name);
}
export async function askDeleteProject(info) {
  if (!(await confirmDialog({ title: `Delete ${info.name}?`, message: 'Its files and what the game saved are deleted from this browser. This can\'t be undone.', okLabel: 'Delete', danger: true }))) return false;
  await deleteProject(info.id);
  if (info.id === project.id) {
    project.open = false;
    const next = (await listProjects())[0];
    if (next) await openProject(next.id);
    else await newFromStarter('window');
  }
  return true;
}
export async function askClearSaves() {
  if (!(await confirmDialog({ title: 'Delete saved data?', message: `This deletes the files that ${project.name} wrote when it ran, such as high scores.`, okLabel: 'Delete', danger: true }))) return;
  await clearSaves(project.id);
  toast('The game starts without saved data next time.');
}

// ---------------------------------------------------------------------------
// Problems

export function nextProblem(by = 1) {
  const list = [...problemsByFile.value.values()].flat().filter((p) => p.path && p.line);
  if (!list.length) { toast('There are no problems.'); return; }
  const line = editor.code?.path ? editor.code.view.state.doc.lineAt(editor.code.view.state.selection.main.head).number : 0;
  const at = list.findIndex((p) => p.path === tabs.active && p.line === line);
  const p = list[(at + by + list.length) % list.length];
  reveal(p.path, p.line, p.column);
}

// ---------------------------------------------------------------------------
// Commands: {id, label, icon, keys, run, when}

const toggle = (key) => () => { settings[key] = !settings[key]; };
const side = (name) => () => { settings.side = settings.side === name ? '' : name; };
const [spriteTool, sfxTool, musicTool] = assetTools;

export const COMMANDS = [
  { id: 'run', label: 'Run', icon: Play, keys: 'F5', run: runGame },
  { id: 'stop', label: 'Stop', icon: CircleStop, keys: 'Shift+F5', run: stopGame, when: () => game.state !== 'empty' },
  { id: 'restart', label: 'Run again', icon: RotateCcw, run: runGame, when: running },
  { id: 'pause', label: 'Pause or continue', icon: Pause, keys: 'F6', run: togglePause, when: running },
  { id: 'step', label: 'Next frame', icon: SkipForward, keys: 'F10', run: stepFrame, when: running },
  { id: 'fullscreen', label: 'Show the game full screen', icon: Maximize, run: fullscreen, when: running },
  { id: 'picture', label: 'Take a screenshot', icon: Camera, run: takePicture, when: running },
  { id: 'record', label: 'Record a video, or stop recording', icon: Video, run: toggleRecording, when: running },
  { id: 'mute', label: 'Turn the sound on or off', icon: Volume2, run: toggle('muted') },
  { id: 'save', label: 'Save', icon: Save, keys: 'Mod+S', run: save },
  { id: 'format', label: 'Format the file', icon: WandSparkles, keys: 'Alt+Shift+F', run: formatFile, when: () => isCode(tabs.active) || isShader(tabs.active) },
  { id: 'quick-open', label: 'Go to file', icon: FileSearch, keys: 'Mod+P', run: () => openPalette('') },
  { id: 'palette', label: 'Command palette', icon: CommandIcon, keys: 'Mod+Shift+P', run: () => openPalette('>') },
  { id: 'symbols', label: 'Go to function or type', icon: Hash, keys: 'Mod+Shift+O', run: () => openPalette('@') },
  { id: 'definition', label: 'Go to definition', icon: SquareCode, keys: 'F12', run: () => editor.code?.followAtCursor(), when: () => isCode(tabs.active) },
  { id: 'back', label: 'Go back', keys: isMac ? 'Ctrl+-' : 'Alt+Left', run: goBack },
  { id: 'rename-symbol', label: 'Rename the name at the cursor', keys: 'F2', run: () => editor.code?.renameAtCursor(), when: () => isCode(tabs.active) },
  { id: 'find', label: 'Find in this file', icon: Search, keys: 'Mod+F', run: () => editor.code?.find() },
  { id: 'search', label: 'Search in all files', icon: Search, keys: 'Mod+Shift+F', run: () => searchFiles() },
  { id: 'next-problem', label: 'Next problem', keys: 'F8', run: () => nextProblem(1) },
  { id: 'check', label: 'Check this file', run: () => check(tabs.active), when: () => isCode(tabs.active) && compiler.state === 'ready' },
  { id: 'new-file', label: 'New file', icon: FilePlus, keys: 'Alt+N', run: () => newFile() },
  { id: 'new-sprite', label: 'New sprite', icon: Image, run: () => newAsset(spriteTool) },
  { id: 'new-sound', label: 'New sound effect', icon: AudioWaveform, run: () => newAsset(sfxTool) },
  { id: 'new-music', label: 'New song', icon: Music, run: () => newAsset(musicTool) },
  { id: 'add-files', label: 'Add files from the computer', icon: Import, run: () => pickAndAdd() },
  { id: 'close-tab', label: 'Close the tab', keys: 'Alt+W', run: () => closeTab(tabs.active), when: () => !!tabs.active },
  { id: 'next-tab', label: 'Next tab', keys: 'Alt+PageDown', run: () => stepTab(1) },
  { id: 'previous-tab', label: 'Previous tab', keys: 'Alt+PageUp', run: () => stepTab(-1) },
  { id: 'new-project', label: 'New project', icon: FolderPlus, run: () => showProjects('new') },
  { id: 'open-project', label: 'Open a project', icon: FolderOpen, keys: 'Mod+O', run: () => showProjects('projects') },
  { id: 'examples', label: 'raylib examples', icon: BookOpen, run: () => showProjects('examples') },
  { id: 'export', label: 'Export', icon: Download, keys: 'Mod+E', run: showExport },
  { id: 'share', label: 'Share as a link', icon: Share2, run: showShare },
  { id: 'reference', label: 'raylib reference', icon: BookOpen, keys: 'F1', run: () => { const name = editor.code?.nameAtCursor(); if (settings.side === 'reference' && !lookup(name)) settings.side = ''; else showReference(lookup(name) ? name : ''); } },
  { id: 'files', label: 'Show or hide the files', keys: 'Mod+B', run: side('files') },
  { id: 'console', label: 'Show or hide the console', keys: 'Mod+J', run: toggle('bottomOpen') },
  { id: 'game', label: 'Show or hide the game', icon: Crop, run: toggle('gameOpen') },
  { id: 'clear-console', label: 'Clear the console', icon: Trash2, run: clearConsole },
  { id: 'clear-saves', label: 'Delete what the game saved', icon: Trash2, run: askClearSaves },
  { id: 'theme', label: 'Switch between light and dark', icon: SunMoon, run: () => { settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; } },
  { id: 'settings', label: 'Settings', icon: Settings, keys: 'Mod+,', run: () => showSettings() },
  { id: 'project-settings', label: 'Project settings', icon: SlidersHorizontal, run: () => showSettings('project') },
  { id: 'shortcuts', label: 'Keyboard shortcuts', icon: Keyboard, run: () => showSettings('keys') },
  { id: 'about', label: 'About Manta', run: showAbout },
];

const byId = new Map(COMMANDS.map((c) => [c.id, c]));
export const command = (id) => byId.get(id);
export function runCommand(id) {
  const c = byId.get(id);
  if (c && (!c.when || c.when())) c.run();
}
export const menuItem = (id, extra = {}) => { const c = byId.get(id); return { label: c.label, icon: c.icon, keys: c.keys, disabled: c.when && !c.when(), action: c.run, ...extra }; };

// ---------------------------------------------------------------------------
// Keyboard

/** 'Mod+Shift+P' for a key event. */
export function keysOf(e) {
  const parts = [];
  if (isMac ? e.metaKey : e.ctrlKey) parts.push('Mod');
  if (isMac && e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  let key = e.key;
  // With Alt, a Mac types other characters: use the key itself.
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (e.code === 'Comma') key = ',';
  else if (key === 'ArrowLeft') key = 'Left';
  return [...parts, key].join('+');
}

const shortcuts = new Map(COMMANDS.filter((c) => c.keys).map((c) => [c.keys, c]));
shortcuts.set('Mod+Enter', byId.get('run'));
shortcuts.set('Mod+K', byId.get('palette'));

function onKey(e) {
  const c = shortcuts.get(keysOf(e));
  if (!c) return;
  // The code editor opens and closes its own search.
  if (c.id === 'find' && (e.target?.closest?.('.cm-editor') || !editor.code?.path)) return;
  if (document.querySelector('dialog[open]') && !['run', 'save'].includes(c.id)) return;
  e.preventDefault?.();
  e.stopPropagation?.();
  runCommand(c.id);
}
export function listenForKeys() {
  addEventListener('keydown', onKey, true);
  onGameKey((m) => onKey(m));
}

export { showMenu };
