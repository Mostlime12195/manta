<script setup>
import { computed, inject, onMounted, ref } from 'vue';
import { FolderUp, Import, MoreHorizontal } from '@lucide/vue';
import { askDeleteProject, askRenameProject, importZip, newFromExample, newFromStarter } from '../actions.js';
import { listProjects } from '../db.js';
import { pickFiles, timeAgo } from '../dom.js';
import { cleanPath, decodeFile } from '../file-types.js';
import { createProject, flush, openProject, project } from '../project.js';
import { STARTERS, examples } from '../starters.js';
import { showMenu, toast } from '../ui.js';

const props = defineProps({ start: { type: String, default: 'projects' } });
const dialog = inject('dialog');
const PAGES = [['projects', 'Your projects'], ['new', 'New project'], ['examples', 'raylib examples']];
const page = ref(props.start);
const busy = ref(false);

const list = ref([]);
const load = async () => { await flush(); list.value = await listProjects(); };
onMounted(load);

const all = ref([]);
const failed = ref(false);
onMounted(async () => { try { all.value = await examples(); } catch { failed.value = true; } });
const query = ref('');
const group = ref('');
const level = ref(0);
const groups = computed(() => [...new Set(all.value.map((e) => e.group))]);
const LEVELS = ['', 'Easy', 'Medium', 'Harder', 'Hard'];
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
  return all.value.filter((e) => (!group.value || e.group === group.value) && (!level.value || e.level === level.value) && words.every((w) => `${e.group} ${e.title}`.toLowerCase().includes(w)));
});

async function leave(work) {
  if (busy.value) return;
  busy.value = true;
  try { if ((await work()) !== false) dialog.finish('done'); } catch (e) { toast(e.message, { type: 'error' }); }
  busy.value = false;
}
const open = (id) => leave(() => id === project.id || openProject(id));
async function pickZip() {
  const [file] = await pickFiles({ accept: '.zip', multiple: false });
  if (file) leave(() => importZip(file));
}
async function pickFolder() {
  const picked = (await pickFiles({ folder: true })).filter((f) => !/(^|\/)(\.git|node_modules|\.DS_Store|build)(\/|$)/.test(f.webkitRelativePath));
  if (!picked.length) return;
  leave(async () => {
    const files = new Map();
    for (const f of picked) {
      const path = cleanPath(f.webkitRelativePath.split('/').slice(1).join('/'));
      if (path) files.set(path, decodeFile(path, new Uint8Array(await f.arrayBuffer())));
    }
    await createProject(picked[0].webkitRelativePath.split('/')[0], files);
  });
}
function more(event, info) {
  showMenu(event.currentTarget, [
    { label: 'Open', action: () => open(info.id) },
    info.id === project.id && { label: 'Rename', action: async () => { await askRenameProject(); load(); } },
    '-',
    { label: 'Delete', danger: true, action: async () => { if (await askDeleteProject(info)) load(); } },
  ]);
}
</script>

<template>
  <div class="pages">
    <nav role="tablist" aria-label="Projects">
      <button v-for="[id, label] in PAGES" :key="id" type="button" role="tab" :aria-selected="page === id" @click="page = id">{{ label }}</button>
    </nav>

    <div v-if="page === 'projects'">
      <div class="page-tools">
        <button type="button" class="btn" @click="pickZip"><Import :size="14" />Import a zip</button>
        <button type="button" class="btn" @click="pickFolder"><FolderUp :size="14" />Import a folder</button>
      </div>
      <div class="project-list">
        <div v-for="p in list" :key="p.id" class="project-row">
          <button type="button" @click="open(p.id)"><strong>{{ p.name }}</strong><small>{{ p.id === project.id ? 'Open now' : timeAgo(p.modified) }}</small></button>
          <button type="button" class="icon-btn" :aria-label="`More for ${p.name}`" @click="more($event, p)"><MoreHorizontal :size="16" /></button>
        </div>
      </div>
    </div>

    <div v-else-if="page === 'new'">
      <div class="cards">
        <button v-for="s in STARTERS" :key="s.id" type="button" class="card" @click="leave(() => newFromStarter(s.id))">
          <img :src="s.picture" alt="" width="320" height="180">
          <span><strong>{{ s.name }}</strong><small>{{ s.text }}</small></span>
        </button>
      </div>
    </div>

    <div v-else>
      <div class="page-tools">
        <input v-model="query" class="input" type="search" placeholder="Search the examples" aria-label="Search the examples" spellcheck="false">
        <select v-model="group" class="input" aria-label="Group"><option value="">All groups</option><option v-for="g in groups" :key="g">{{ g }}</option></select>
        <select v-model.number="level" class="input" aria-label="Level"><option :value="0">All levels</option><option v-for="n in 4" :key="n" :value="n">{{ LEVELS[n] }}</option></select>
      </div>
      <p v-if="failed" class="empty">The list of examples could not be downloaded.</p>
      <div class="cards">
        <button v-for="e in shown" :key="e.id" type="button" class="card" @click="leave(() => newFromExample(e))">
          <img v-if="e.picture" :src="`examples/${e.group}/${e.id}.png`" alt="" loading="lazy" width="320" height="180"><span v-else class="no-picture" />
          <span><strong>{{ e.title }}</strong><small>{{ e.group }}, {{ LEVELS[e.level].toLowerCase() }}</small></span>
        </button>
      </div>
      <p v-if="all.length && !shown.length" class="empty">No example matches.</p>
    </div>
  </div>
</template>
