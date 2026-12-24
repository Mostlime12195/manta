<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { CaseSensitive, Regex, WholeWord } from '@lucide/vue';
import { reveal, searchPanel } from '../actions.js';
import { files, paths, writeFile } from '../project.js';
import { toast } from '../ui.js';

const emit = defineEmits(['opened']);
const input = ref(null);
const query = ref('');
const replacement = ref('');
const cased = ref(false);
const word = ref(false);
const regex = ref(false);
const MAX = 1000;

const pattern = computed(() => {
  if (!query.value) return null;
  let source = regex.value ? query.value : query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (word.value) source = `\\b(?:${source})\\b`;
  try { return new RegExp(source, `gm${cased.value ? '' : 'i'}`); } catch { return null; }
});
const results = computed(() => {
  if (!pattern.value) return [];
  const out = [];
  let count = 0;
  for (const path of paths.value) {
    const text = files.get(path);
    if (typeof text !== 'string') continue;
    const found = [];
    let line = 1;
    let at = 0;
    for (const m of text.matchAll(pattern.value)) {
      if (!m[0]) continue;
      for (let i = text.indexOf('\n', at); i >= 0 && i < m.index; i = text.indexOf('\n', i + 1)) { line++; at = i + 1; }
      const start = text.lastIndexOf('\n', m.index - 1) + 1;
      const end = text.indexOf('\n', m.index);
      const whole = text.slice(start, end < 0 ? text.length : end);
      const column = m.index - start;
      const cut = Math.max(0, column - 30);
      found.push({ line, column: column + 1, length: m[0].length, before: (cut ? '…' : '') + whole.slice(cut, column).trimStart(), match: m[0].split('\n')[0], after: whole.slice(column + m[0].length, column + 160) });
      if (++count >= MAX) break;
    }
    if (found.length) out.push({ path, found });
    if (count >= MAX) break;
  }
  return out;
});
const total = computed(() => results.value.reduce((n, r) => n + r.found.length, 0));

function replaceAll() {
  let n = 0;
  for (const { path } of results.value) {
    const text = files.get(path);
    const next = text.replace(pattern.value, (...m) => { n++; return regex.value ? replacement.value.replace(/\$(\d)/g, (_, d) => m[+d] ?? '') : replacement.value; });
    writeFile(path, next);
  }
  toast(`${n} ${n === 1 ? 'place was' : 'places were'} replaced.`);
}
function open(path, f) {
  reveal(path, f.line, f.column, f.length);
  emit('opened');
}
onMounted(() => {
  searchPanel.focus = (text) => {
    if (text) query.value = text;
    nextTick(() => { input.value.focus(); input.value.select(); });
  };
});
onBeforeUnmount(() => { searchPanel.focus = null; });
</script>

<template>
  <section class="panel search">
    <header class="panel-head"><h2>Search</h2></header>
    <div class="search-fields">
      <div class="input-row">
        <input ref="input" v-model="query" class="input" placeholder="Search in all files" aria-label="Search in all files" spellcheck="false">
        <button type="button" class="icon-btn small" :aria-pressed="cased" title="Upper and lower case differ" aria-label="Upper and lower case differ" @click="cased = !cased"><CaseSensitive :size="15" /></button>
        <button type="button" class="icon-btn small" :aria-pressed="word" title="Whole words" aria-label="Whole words" @click="word = !word"><WholeWord :size="15" /></button>
        <button type="button" class="icon-btn small" :aria-pressed="regex" title="Regular expression" aria-label="Regular expression" @click="regex = !regex"><Regex :size="15" /></button>
      </div>
      <div class="input-row">
        <input v-model="replacement" class="input" placeholder="Replace with" aria-label="Replace with" spellcheck="false">
        <button type="button" class="btn small" :disabled="!total" @click="replaceAll">Replace all</button>
      </div>
    </div>
    <p v-if="query" class="search-count">{{ pattern ? (total ? `${total >= MAX ? `The first ${MAX}` : total} in ${results.length} ${results.length === 1 ? 'file' : 'files'}` : 'Nothing found') : 'The expression is not complete' }}</p>
    <div class="search-results">
      <details v-for="r in results" :key="r.path" open>
        <summary>{{ r.path }} <span class="count">{{ r.found.length }}</span></summary>
        <button v-for="(f, i) in r.found" :key="i" type="button" @click="open(r.path, f)"><span class="search-line">{{ f.line }}</span><span>{{ f.before }}</span><mark>{{ f.match }}</mark><span>{{ f.after }}</span></button>
      </details>
    </div>
  </section>
</template>
