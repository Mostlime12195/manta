<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { AudioLines, AudioWaveform, Box, Braces, ChevronDown, ChevronRight, CodeXml, File, FilePlus, FileText, Image, Import, Music, Sparkles, Type } from '@lucide/vue';
import { addFiles, assetTools, deletePaths, duplicate, movePaths, newAsset, newFile, pickAndAdd, renamePath } from '../actions.js';
import { problemsByFile } from '../compiler.js';
import { download, toBytes } from '../dom.js';
import { baseName, extension, folderOf, isCode, isShader } from '../file-types.js';
import { comparePaths, files, openTab, paths, project, tabs } from '../project.js';
import { showMenu } from '../ui.js';

const emit = defineEmits(['opened']);
const closed = reactive(new Set());
const tree = ref(null);
const over = ref(null);
const current = ref('');

watch(() => project.id, () => closed.clear());
watch(() => tabs.active, (path) => {
  current.value = path;
  for (let f = folderOf(path); f; f = folderOf(f)) closed.delete(f);
  nextTick(() => tree.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }));
});

/** The rows that show: folders first, then files. */
const rows = computed(() => {
  const root = { folders: new Map(), files: [] };
  for (const path of paths.value) {
    let at = root;
    const parts = path.split('/');
    for (let i = 0; i < parts.length - 1; i++) {
      if (!at.folders.has(parts[i])) at.folders.set(parts[i], { folders: new Map(), files: [], path: parts.slice(0, i + 1).join('/') });
      at = at.folders.get(parts[i]);
    }
    at.files.push(path);
  }
  const out = [];
  const add = (node, depth) => {
    for (const [name, folder] of [...node.folders].sort(([a], [b]) => comparePaths(a, b))) {
      out.push({ path: folder.path, name, depth, folder: true, open: !closed.has(folder.path) });
      if (!closed.has(folder.path)) add(folder, depth + 1);
    }
    for (const path of node.files) out.push({ path, name: baseName(path), depth });
  };
  add(root, 0);
  return out;
});

function iconOf(path) {
  const ext = extension(path);
  if (isCode(path)) return CodeXml;
  if (isShader(path)) return Sparkles;
  if (/^(png|jpe?g|gif|bmp|webp|svg|qoi|dds|tga|hdr)$/.test(ext)) return Image;
  if (ext === 'sfx') return AudioWaveform;
  if (/^(song|xm|mod)$/.test(ext)) return Music;
  if (/^(wav|ogg|mp3|flac)$/.test(ext)) return AudioLines;
  if (/^(ttf|otf|fnt)$/.test(ext)) return Type;
  if (/^(obj|gltf|glb|iqm|m3d|vox|mtl)$/.test(ext)) return Box;
  if (ext === 'json') return Braces;
  if (/^(txt|md)$/.test(ext)) return FileText;
  return File;
}
const marks = computed(() => {
  const map = new Map();
  for (const [path, list] of problemsByFile.value) {
    const kind = list.some((p) => p.severity === 'error') ? 'error' : 'warning';
    for (let at = path; at; at = folderOf(at)) if (map.get(at) !== 'error') map.set(at, kind);
  }
  return map;
});

function choose(row) {
  current.value = row.path;
  if (row.folder) { if (closed.has(row.path)) closed.delete(row.path); else closed.add(row.path); } else { openTab(row.path); emit('opened'); }
}

const addMenu = (folder) => [
  { label: 'New file', icon: FilePlus, keys: 'Alt+N', action: () => newFile(folder) },
  { label: 'New sprite', icon: Image, action: () => newAsset(assetTools[0], folder || null) },
  { label: 'New sound effect', icon: AudioWaveform, action: () => newAsset(assetTools[1], folder || null) },
  { label: 'New song', icon: Music, action: () => newAsset(assetTools[2], folder || null) },
  { label: 'Add files from the computer', icon: Import, action: () => pickAndAdd(folder) },
];
function menu(e, row) {
  current.value = row.path;
  const at = { x: e.clientX || e.currentTarget.getBoundingClientRect().right, y: e.clientY || e.currentTarget.getBoundingClientRect().bottom };
  showMenu(at, [
    ...(row.folder ? [...addMenu(row.path), '-'] : []),
    { label: 'Rename or move', keys: 'F2', action: () => renamePath(row.path) },
    !row.folder && { label: 'Duplicate', action: () => duplicate(row.path) },
    { label: 'Copy the path', action: () => navigator.clipboard.writeText(row.path) },
    !row.folder && { label: 'Download', action: () => download(new Blob([toBytes(files.get(row.path))]), row.name) },
    '-',
    { label: 'Delete', keys: 'Delete', danger: true, action: () => deletePaths([row.path]) },
  ]);
}

function key(e) {
  const list = rows.value;
  const i = list.findIndex((r) => r.path === current.value);
  const row = list[i];
  const go = (n) => { const next = list[Math.max(0, Math.min(list.length - 1, n))]; if (next) { current.value = next.path; nextTick(() => tree.value.querySelector('[tabindex="0"]')?.focus()); } };
  switch (e.key) {
    case 'ArrowDown': go(i + 1); break;
    case 'ArrowUp': go(i - 1); break;
    case 'Home': go(0); break;
    case 'End': go(list.length - 1); break;
    case 'ArrowRight': if (row?.folder && !row.open) closed.delete(row.path); else go(i + 1); break;
    case 'ArrowLeft': if (row?.folder && row.open) closed.add(row.path); else if (row && folderOf(row.path)) go(list.findIndex((r) => r.path === folderOf(row.path))); break;
    case 'Enter': case ' ': if (row) choose(row); break;
    case 'F2': if (row) renamePath(row.path); break;
    case 'Delete': case 'Backspace': if (row) deletePaths([row.path]); break;
    default: return;
  }
  e.preventDefault();
  e.stopPropagation();
}

function drag(e, row) {
  e.dataTransfer.setData('application/x-manta', row.path);
  if (!row.folder) e.dataTransfer.setData('text/plain', row.path);
  e.dataTransfer.effectAllowed = 'copyMove';
}
const target = (row) => (row ? (row.folder ? row.path : folderOf(row.path)) : '');
function dragOver(e, row) {
  if (!e.dataTransfer.types.includes('application/x-manta')) return;
  e.preventDefault();
  e.stopPropagation();
  over.value = target(row);
}
function drop(e, row) {
  const from = e.dataTransfer.getData('application/x-manta');
  over.value = null;
  if (!from) return;
  e.preventDefault();
  e.stopPropagation();
  const folder = target(row);
  const to = folder ? `${folder}/${baseName(from)}` : baseName(from);
  if (to === from || folder === from || folder.startsWith(`${from}/`)) return;
  if (files.has(from)) movePaths([[from, to]]);
  else movePaths(paths.value.filter((p) => p.startsWith(`${from}/`)).map((p) => [p, to + p.slice(from.length)]));
}
async function paste(e) {
  const list = [...e.clipboardData.files];
  if (list.length) { e.preventDefault(); addFiles(list); }
}
</script>

<template>
  <section class="panel files" @paste="paste">
    <header class="panel-head">
      <h2>Files</h2>
      <button type="button" class="icon-btn small" title="Add a file" aria-label="Add a file" @click="showMenu($event.currentTarget, addMenu(''))"><FilePlus :size="15" /></button>
    </header>
    <div ref="tree" class="tree" role="tree" aria-label="Files" :class="{ target: over === '' }" @keydown="key" @dragover="dragOver($event, null)" @dragleave="over = null" @drop="drop($event, null)" @contextmenu.self.prevent="showMenu({ x: $event.clientX, y: $event.clientY }, addMenu(''))">
      <button
        v-for="(row, i) in rows" :key="row.path" type="button" role="treeitem" draggable="true"
        :aria-selected="row.path === tabs.active" :aria-expanded="row.folder ? row.open : undefined" :aria-level="row.depth + 1"
        :tabindex="row.path === current || (i === 0 && !rows.some((r) => r.path === current)) ? 0 : -1"
        :data-folder="target(row)" :class="[marks.get(row.path), { target: over && target(row) === over }]" :style="{ paddingLeft: `${8 + row.depth * 14}px` }" :title="row.path"
        @click="choose(row)" @contextmenu.prevent.stop="menu($event, row)" @dragstart="drag($event, row)" @dragover="dragOver($event, row)" @drop="drop($event, row)"
      >
        <component :is="row.open ? ChevronDown : ChevronRight" v-if="row.folder" :size="14" class="tree-icon" />
        <component :is="iconOf(row.path)" v-else :size="14" class="tree-icon" />
        <span class="tree-name">{{ row.name }}</span>
      </button>
    </div>
  </section>
</template>
