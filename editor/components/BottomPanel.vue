<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronDown, ChevronUp, CircleX, Copy, Trash2, TriangleAlert } from '@lucide/vue';
import { reveal } from '../actions.js';
import { problemCounts, problems } from '../compiler.js';
import { clearConsole, lines, withLinks } from '../console.js';
import { files } from '../project.js';
import { settings } from '../settings.js';
import { toast } from '../ui.js';

const emit = defineEmits(['opened']);
const body = ref(null);
const filter = ref('');
let atEnd = true;

const shown = computed(() => {
  const text = filter.value.toLowerCase();
  return lines.value.filter((l) => (settings.engineLog || l.level !== 'engine') && (!text || l.text.toLowerCase().includes(text)));
});
const hidden = computed(() => (settings.engineLog ? 0 : lines.value.reduce((n, l) => n + (l.level === 'engine'), 0)));
// Only the last lines are in the page: thousands of them would make it slow.
const MAX = 600;
const visible = computed(() => shown.value.slice(-MAX));

watch(visible, async () => {
  await nextTick();
  if (atEnd && body.value) body.value.scrollTop = body.value.scrollHeight;
});
watch(() => [settings.bottomTab, settings.bottomOpen], async () => { atEnd = true; await nextTick(); if (settings.bottomTab === 'console' && body.value) body.value.scrollTop = body.value.scrollHeight; });
const scrolled = (e) => { atEnd = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 24; };

function choose(tab) {
  if (settings.bottomTab === tab && settings.bottomOpen) settings.bottomOpen = false;
  else { settings.bottomTab = tab; settings.bottomOpen = true; }
}
function open(place) {
  if (reveal(place.path, place.line, place.column || 1)) emit('opened');
}
async function copy() {
  const text = settings.bottomTab === 'console'
    ? shown.value.map((l) => l.text + (l.frames || []).map((f) => `\n  at ${f.name} (${f.path}:${f.line})`).join('')).join('\n')
    : problems.value.map((p) => `${p.path}:${p.line}:${p.column}: ${p.severity}: ${p.message}`).join('\n');
  await navigator.clipboard.writeText(text);
  toast('Copied.');
}
const has = (path) => files.has(path);
</script>

<template>
  <section class="bottom" aria-label="Output">
    <header class="bottom-bar">
      <div class="tabs-row" role="tablist">
        <button type="button" role="tab" :aria-selected="settings.bottomTab === 'console'" @click="choose('console')">Console</button>
        <button type="button" role="tab" :aria-selected="settings.bottomTab === 'problems'" @click="choose('problems')">Problems<span v-if="problems.length" class="count" :class="{ error: problemCounts.errors }">{{ problems.length }}</span></button>
      </div>
      <span class="spacer" />
      <template v-if="settings.bottomOpen">
        <template v-if="settings.bottomTab === 'console'">
          <label class="check" title="What raylib prints itself"><input v-model="settings.engineLog" type="checkbox"><span>raylib's log<span v-if="hidden" class="count">{{ hidden }}</span></span></label>
          <input v-model="filter" class="input small" type="search" placeholder="Filter" aria-label="Filter the console" spellcheck="false">
        </template>
        <button type="button" class="icon-btn small" title="Copy all" aria-label="Copy all" @click="copy"><Copy :size="14" /></button>
        <button v-if="settings.bottomTab === 'console'" type="button" class="icon-btn small" title="Clear" aria-label="Clear" @click="clearConsole"><Trash2 :size="14" /></button>
      </template>
      <button type="button" class="icon-btn small hide-on-phone" :title="settings.bottomOpen ? 'Hide' : 'Show'" :aria-label="settings.bottomOpen ? 'Hide' : 'Show'" @click="settings.bottomOpen = !settings.bottomOpen"><ChevronDown v-if="settings.bottomOpen" :size="15" /><ChevronUp v-else :size="15" /></button>
    </header>
    <div v-if="settings.bottomTab === 'console'" ref="body" class="console" role="log" @scroll.passive="scrolled">
      <p v-if="shown.length > MAX" class="line note">{{ shown.length - MAX }} earlier lines aren't shown. “Copy all” has them.</p>
      <div v-for="l in visible" :key="l.id" class="line" :class="l.level">
        <span v-if="l.count > 1" class="count">{{ l.count }}</span>
        <span class="text"><template v-for="(part, i) in withLinks(l.text, has)" :key="i"><button v-if="part.path" type="button" class="link" @click="open(part)">{{ part.text }}</button><template v-else>{{ part }}</template></template></span>
        <ol v-if="l.frames?.length" class="frames">
          <li v-for="(f, i) in l.frames" :key="i">at {{ f.name }} <button type="button" class="link" :disabled="!has(f.path)" @click="open(f)">{{ f.path }}:{{ f.line }}</button></li>
        </ol>
      </div>
      <p v-if="!visible.length" class="empty">{{ filter ? 'No line matches.' : 'What the game prints shows up here.' }}</p>
    </div>
    <div v-else class="problems">
      <button v-for="(p, i) in problems" :key="i" type="button" :disabled="!p.line" @click="open(p)">
        <CircleX v-if="p.severity === 'error'" :size="14" class="error" /><TriangleAlert v-else :size="14" class="warning" />
        <span class="text">{{ p.message }}<span v-for="(n, j) in p.notes" :key="j" class="note">{{ n.message }}</span></span>
        <span class="place">{{ p.path }}<template v-if="p.line">:{{ p.line }}</template></span>
      </button>
      <p v-if="!problems.length" class="empty">The compiler has nothing to complain about.</p>
    </div>
  </section>
</template>
