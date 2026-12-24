<script setup>
// One box for everything: files, > commands, @ functions and types, : lines.
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { COMMANDS, editor, reveal } from '../actions.js';
import { keyLabel } from '../dom.js';
import { baseName, folderOf } from '../file-types.js';
import { paths, tabs } from '../project.js';
import { allSymbols } from '../symbols.js';
import { overlays } from '../ui.js';

const props = defineProps({ start: { type: String, default: '' } });
const text = ref(props.start);
const index = ref(0);
const box = ref(null);
const input = ref(null);
const list = ref(null);

/** How well a query matches: letters in order, better at the starts of words. null if it doesn't. */
function score(query, target) {
  if (!query) return 0;
  const q = query.toLowerCase().replace(/\s+/g, '');
  const lower = target.toLowerCase();
  const whole = lower.indexOf(query.toLowerCase());
  if (whole >= 0) return 1000 - whole - target.length / 10 + (whole === 0 || /[\W_]/.test(target[whole - 1]) ? 200 : 0);
  let points = 0;
  let at = 0;
  let last = -2;
  for (const c of q) {
    const i = lower.indexOf(c, at);
    if (i < 0) return null;
    if (i === last + 1) points += 5;
    if (i === 0 || /[\W_]/.test(target[i - 1]) || (target[i] !== lower[i] && target[i - 1] === lower[i - 1])) points += 8;
    points -= (i - at) / 10;
    last = i;
    at = i + 1;
  }
  return points;
}
const ranked = (items, query, name) => items.map((x) => [score(query, name(x)), x]).filter(([s]) => s !== null).sort((a, b) => b[0] - a[0]).slice(0, 80).map(([, x]) => x);

const results = computed(() => {
  const t = text.value;
  if (t.startsWith('>')) {
    return ranked(COMMANDS.filter((c) => !c.when || c.when()), t.slice(1).trim(), (c) => c.label).map((c) => ({ label: c.label, icon: c.icon, keys: c.keys, run: c.run }));
  }
  if (t.startsWith('@')) {
    return ranked(allSymbols().filter((s) => s.kind !== 'field' && s.kind !== 'value' && (s.strength > 1)), t.slice(1).trim(), (s) => s.name).map((s) => ({ label: s.name, detail: `${s.path}:${s.line}`, run: () => reveal(s.path, s.line, s.column, s.name.length) }));
  }
  if (t.startsWith(':')) {
    const [line, column] = t.slice(1).split(/[:,]/).map(Number);
    return line ? [{ label: `Go to line ${line}`, run: () => editor.code?.path && editor.code.goTo(line, column || 1) }] : [];
  }
  const [, query, line] = /^(.*?)(?::(\d+))?$/.exec(t.trim());
  const list = query ? ranked(paths.value, query, (p) => p) : [...tabs.list.filter((p) => p !== tabs.active), ...paths.value.filter((p) => !tabs.list.includes(p)), ...(tabs.active ? [tabs.active] : [])];
  return list.map((p) => ({ label: baseName(p), detail: folderOf(p), run: () => reveal(p, +line || 0) }));
});

watch(text, () => { index.value = 0; });
watch(index, () => nextTick(() => list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })));
const close = () => box.value.close();
function run(item) {
  if (!item) return;
  close();
  nextTick(() => item.run());
}
function key(e) {
  const n = results.value.length;
  if (e.key === 'ArrowDown') index.value = (index.value + 1) % n;
  else if (e.key === 'ArrowUp') index.value = (index.value - 1 + n) % n;
  else if (e.key === 'Enter') run(results.value[index.value]);
  else return;
  e.preventDefault();
}
onMounted(() => {
  box.value.showModal();
  input.value.focus();
  input.value.setSelectionRange(text.value.length, text.value.length);
});
</script>

<template>
  <dialog ref="box" class="palette" aria-label="Command palette" @close="overlays.palette = null" @mousedown.self="close">
    <input ref="input" v-model="text" class="input" placeholder="File name, > command, @ function, : line" aria-label="Search" spellcheck="false" autocomplete="off" @keydown="key">
    <div ref="list" class="palette-list" role="listbox">
      <button v-for="(r, i) in results" :key="i" type="button" role="option" tabindex="-1" :aria-selected="i === index" @click="run(r)" @mousemove="index = i">
        <component :is="r.icon" v-if="r.icon" :size="14" /><span v-else-if="text.startsWith('>')" class="no-icon" />
        <span class="label">{{ r.label }}</span><span v-if="r.detail" class="detail">{{ r.detail }}</span><kbd v-if="r.keys">{{ keyLabel(r.keys) }}</kbd>
      </button>
      <p v-if="!results.length" class="empty">Nothing matches.</p>
    </div>
  </dialog>
</template>
