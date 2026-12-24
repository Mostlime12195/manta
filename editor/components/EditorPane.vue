<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { X } from '@lucide/vue';
import { editor, formatFile, goToDefinition, menuItem, newFile, renamePath, renameSymbol } from '../actions.js';
import { assetTools } from '../assets/index.js';
import { CodeEditor } from '../code.js';
import { checkSoon, compiler, problemsByFile } from '../compiler.js';
import { docs } from '../docs.js';
import { cursor } from '../cursor.js';
import { isCode, kindOf } from '../file-types.js';
import { closeTab, files, onFiles, openTab, paths, project, tabTitle, tabs, writeFile } from '../project.js';
import { settings } from '../settings.js';
import { showMenu, toast, openDialog } from '../ui.js';
import AssetPreview from './AssetPreview.vue';

const codeHost = ref(null);
const toolHost = ref(null);
const tools = new Map(); // path -> {tool, instance}
const asCode = reactive(new Set()); // .sfx and .song files to show as text

const toolOf = (path) => (asCode.has(path) ? null : assetTools.find((t) => t.match(path) && (t.id !== 'sprite' || files.get(path) instanceof Uint8Array)));
const view = computed(() => {
  const path = tabs.active;
  if (!path || !files.has(path)) return 'none';
  if (toolOf(path)) return 'tool';
  return kindOf(path, files.get(path)) === 'code' ? 'code' : 'preview';
});

let code = null;
let writing = false;

function show() {
  const path = tabs.active;
  if (view.value === 'code') {
    code.open(path);
    code.setMarks(problemsByFile.value.get(path) || []);
    if (isCode(path)) checkSoon(path, 0);
  } else code.hide();
  for (const [p, t] of tools) t.instance.el.hidden = view.value !== 'tool' || p !== path;
  if (view.value === 'tool') openTool(path);
}

function openTool(path) {
  if (!tools.has(path)) {
    const tool = toolOf(path);
    const host = {
      path,
      read: (p) => files.get(p),
      write: (p, data) => { writing = true; writeFile(p, data, 'tool'); writing = false; },
      exists: (p) => files.has(p),
      list: () => paths.value,
      open: (p) => openTab(p),
      setDirty: (on) => { if (on) tabs.dirty[path] = true; else delete tabs.dirty[path]; },
      toast: (message, options) => toast(message, options),
      ui: { openDialog, toast },
    };
    let instance;
    try { instance = tool.open(host); } catch (e) {
      toast(`${path} could not be opened: ${e.message}`, { type: 'error' });
      asCode.add(path);
      return;
    }
    tools.set(path, { tool, instance });
    toolHost.value.append(instance.el);
  }
  const { instance } = tools.get(path);
  requestAnimationFrame(() => { instance.resize?.(); instance.focus?.(); });
}
function closeTool(path) {
  const t = tools.get(path);
  if (!t) return;
  tools.delete(path);
  t.instance.dispose?.();
  t.instance.el.remove();
}

editor.saveAsset = async (path) => { await tools.get(path)?.instance.save(); };

async function askClose(path) {
  // What an asset tool has unsaved is saved: there's always undo in the tool, but not after closing it.
  if (tabs.dirty[path]) await editor.saveAsset(path);
  closeTab(path);
  closeTool(path);
}

const stop = onFiles((path, data, from) => {
  if (!path) { code.forgetAll(); for (const p of [...tools.keys()]) closeTool(p); asCode.clear(); return; }
  if (data === null) { code.forget(path); closeTool(path); return; }
  if (from === 'editor') return;
  if (typeof data === 'string') code.setText(path, data);
  // Something else than the tool itself changed the file: open it again.
  if (!writing && tools.has(path)) { closeTool(path); if (tabs.active === path) queueMicrotask(show); }
});

onMounted(() => {
  code = new CodeEditor(codeHost.value, {
    change: (path, text) => writeFile(path, text, 'editor'),
    cursor: (line, column, selected) => Object.assign(cursor, { line, column, selected }),
    follow: goToDefinition,
    rename: renameSymbol,
    format: formatFile,
  });
  editor.code = code;
  show();
});
onBeforeUnmount(() => { stop(); code.view.destroy(); editor.code = null; });

watch(() => [tabs.active, view.value, project.id], () => show(), { flush: 'post' });
watch(problemsByFile, (map) => { if (view.value === 'code') code.setMarks(map.get(tabs.active) || []); });
watch(() => compiler.state, (state) => { if (state === 'ready' && isCode(tabs.active)) checkSoon(tabs.active, 0); });
watch(docs, () => code.refresh());
watch(() => ['tabSize', 'insertSpaces', 'wordWrap', 'lineNumbers', 'showWhitespace', 'closeBrackets', 'autocomplete', 'colorSwatches'].map((k) => settings[k]), () => code.applySettings());
watch(() => settings.fontSize, () => code.view.requestMeasure());

const strip = ref(null);
watch(() => tabs.active, () => strip.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), { flush: 'post' });

let dragged = '';
function dropOn(path) {
  if (!dragged || dragged === path) return;
  const list = tabs.list.filter((p) => p !== dragged);
  list.splice(list.indexOf(path) + (tabs.list.indexOf(dragged) < tabs.list.indexOf(path) ? 1 : 0), 0, dragged);
  tabs.list = list;
}
function tabMenu(e, path) {
  showMenu({ x: e.clientX, y: e.clientY }, [
    { label: 'Close', keys: 'Alt+W', action: () => askClose(path) },
    { label: 'Close the others', disabled: tabs.list.length < 2, action: () => { for (const p of tabs.list.filter((x) => x !== path)) askClose(p); } },
    { label: 'Close all', action: () => { for (const p of [...tabs.list]) askClose(p); } },
    '-',
    { label: 'Rename or move', action: () => renamePath(path) },
    { label: 'Copy the path', action: () => navigator.clipboard.writeText(path) },
    /\.(sfx|song)$/.test(path) && { label: asCode.has(path) ? 'Open in its editor' : 'Open as text', action: () => { if (asCode.has(path)) asCode.delete(path); else { closeTool(path); asCode.add(path); } openTab(path); } },
  ]);
}
const problemsOf = (path) => { const list = problemsByFile.value.get(path); return !list ? '' : list.some((p) => p.severity === 'error') ? 'error' : 'warning'; };
</script>

<template>
  <section class="editor-pane" aria-label="Editor">
    <div v-if="tabs.list.length" ref="strip" class="tabs" role="tablist" @wheel="(e) => { if (!e.deltaX) strip.scrollLeft += e.deltaY; }">
      <div
        v-for="path in tabs.list" :key="path" class="tab" role="tab" :aria-selected="path === tabs.active" :title="path" draggable="true" :class="problemsOf(path)"
        @mousedown.left="openTab(path)" @auxclick.middle="askClose(path)" @mousedown.middle.prevent @contextmenu.prevent="tabMenu($event, path)"
        @dragstart="dragged = path" @dragover.prevent @drop="dropOn(path)"
      >
        <span>{{ tabTitle(path) }}</span>
        <button type="button" :class="{ dirty: tabs.dirty[path] }" :aria-label="`Close ${path}`" @mousedown.stop @click="askClose(path)"><X :size="13" /></button>
      </div>
    </div>
    <div class="editor-body">
      <div v-show="view === 'code'" ref="codeHost" class="code-host" />
      <div v-show="view === 'tool'" ref="toolHost" class="tool-host" />
      <AssetPreview v-if="view === 'preview'" :key="tabs.active" :path="tabs.active" />
      <div v-if="view === 'none'" class="empty-pane">
        <p>No file is open.</p>
        <button type="button" class="btn" @click="newFile()">New file</button>
        <button type="button" class="btn ghost" @click="menuItem('quick-open').action()">Go to file</button>
      </div>
    </div>
  </section>
</template>
