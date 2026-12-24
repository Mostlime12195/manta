<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { addFiles, listenForKeys, newFromStarter, openExampleById, showProjects } from '../actions.js';
import { compiler, problems } from '../compiler.js';
import { loadDocs } from '../docs.js';
import { game, preload, runGame } from '../game.js';
import { files, lastProject, openProject, project, tabs } from '../project.js';
import { settings } from '../settings.js';
import { openShared } from '../share.js';
import { listProjects } from '../db.js';
import { toast } from '../ui.js';
import ActivityBar from './ActivityBar.vue';
import BottomPanel from './BottomPanel.vue';
import EditorPane from './EditorPane.vue';
import GamePane from './GamePane.vue';
import OverlayHost from './OverlayHost.vue';
import PhoneBar from './PhoneBar.vue';
import SideBar from './SideBar.vue';
import SplitBar from './SplitBar.vue';
import StatusBar from './StatusBar.vue';
import TopBar from './TopBar.vue';

const narrow = matchMedia('(max-width: 760px)');
const phone = ref(narrow.matches);
narrow.addEventListener('change', () => { phone.value = narrow.matches; });
const view = ref('code'); // on a phone: files | code | game | console
const ready = ref(false);
const dropping = ref(false);

const main = ref(null);
const middle = ref(null);
const layout = computed(() => ({
  '--side': settings.side ? `${settings.sideWidth}px` : '0px',
  '--game': settings.gameOpen ? `${settings.gameWidth * 100}%` : '0px',
  '--bottom': settings.bottomOpen ? `${settings.bottomHeight}px` : '32px',
}));

function resizeSide(x) { settings.sideWidth = Math.round(Math.min(520, Math.max(150, x - 44))); }
function resizeGame(x) {
  const box = main.value.getBoundingClientRect();
  settings.gameWidth = Math.min(0.8, Math.max(0.15, (box.right - x) / box.width));
}
function resizeBottom(y) {
  const box = middle.value.getBoundingClientRect();
  settings.bottomHeight = Math.round(Math.min(box.height - 120, Math.max(70, box.bottom - y)));
}

// On a phone, the game comes to the front when it runs, and the console when it can't.
watch(() => game.state, (state) => {
  if (!phone.value) return;
  if (state === 'building' || state === 'running') view.value = 'game';
  if (state === 'crashed' || state === 'failed') view.value = 'console';
});

async function start() {
  loadDocs().catch(() => toast('The raylib reference could not be loaded.', { type: 'error' }));
  listenForKeys();
  try {
    if (await openShared()) { ready.value = true; preload(); return; }
    const query = new URLSearchParams(location.search);
    if (query.get('example')) {
      history.replaceState(null, '', location.pathname);
      if (await openExampleById(query.get('example'))) { ready.value = true; preload(); runGame(); return; }
    }
    const last = lastProject();
    if (last && (await openProject(last))) { ready.value = true; preload(); return; }
    const [first] = await listProjects();
    if (first && (await openProject(first.id))) { ready.value = true; preload(); return; }
    await newFromStarter('window');
    ready.value = true;
    preload();
    if (!settings.welcomed) { settings.welcomed = true; showProjects('new'); }
  } catch (e) {
    console.error(e);
    toast(`This browser doesn't let the page keep files: ${e.message}`, { type: 'error', timeout: 0 });
  }
}
onMounted(start);

// Files dropped anywhere are added to the project.
let depth = 0;
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
function enter(e) { if (hasFiles(e)) { depth++; dropping.value = true; } }
function leave(e) { if (hasFiles(e) && --depth <= 0) { depth = 0; dropping.value = false; } }
async function drop(e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  dropping.value = false;
  const list = [];
  const read = async (entry, at) => {
    if (entry.isFile) list.push({ path: at + entry.name, file: await new Promise((ok, no) => entry.file(ok, no)) });
    else {
      const reader = entry.createReader();
      for (;;) {
        const part = await new Promise((ok, no) => reader.readEntries(ok, no));
        if (!part.length) break;
        for (const x of part) await read(x, `${at}${entry.name}/`);
      }
    }
  };
  for (const entry of [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean)) await read(entry, '');
  const folder = e.target.closest?.('[data-folder]')?.dataset.folder || '';
  if (list.length) addFiles(list, folder);
}

window.manta = { project, files, tabs, game, compiler, problems }; // for the tests, and for the curious
</script>

<template>
  <div class="app" :class="{ phone }" :data-view="view" :style="layout" @dragenter="enter" @dragleave="leave" @dragover="hasFiles($event) && $event.preventDefault()" @drop="drop">
    <TopBar :phone="phone" />
    <div ref="main" class="main">
      <ActivityBar v-if="!phone" />
      <SideBar v-show="settings.side || phone" :phone="phone" @opened="view = 'code'" />
      <SplitBar v-if="settings.side && !phone" direction="x" label="Width of the side bar" @move="resizeSide" />
      <div ref="middle" class="middle">
        <EditorPane v-if="ready" />
        <SplitBar v-if="settings.bottomOpen && !phone" direction="y" label="Height of the console" @move="resizeBottom" />
        <BottomPanel @opened="view = 'code'" />
      </div>
      <SplitBar v-if="settings.gameOpen && !phone" direction="x" label="Width of the game" @move="resizeGame" />
      <GamePane v-show="settings.gameOpen || phone" />
    </div>
    <PhoneBar v-if="phone" v-model="view" />
    <StatusBar v-else />
    <div v-if="dropping" class="drop-hint">Drop files or folders to add them to the project</div>
  </div>
  <OverlayHost />
</template>
