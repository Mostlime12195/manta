<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { X } from '@lucide/vue';
import { editor, newFromExample, reference } from '../actions.js';
import { docs, lookup, param, signature } from '../docs.js';
import { examples } from '../starters.js';
import { isCode } from '../file-types.js';
import { tabs } from '../project.js';

const emit = defineEmits(['opened']);
const input = ref(null);
const list = ref(null);
const query = ref('');
const open = ref('');
const group = ref('');
const used = ref([]); // examples that have the function in their title or group

const GROUPS = { functions: 'Functions', structs: 'Structs', enums: 'Enums', colors: 'Colors' };

const everything = computed(() => {
  const d = docs.value;
  if (!d) return [];
  const names = new Map();
  for (const f of d.functions) { const g = `${f.header === 'raylib.h' ? '' : `${f.header.replace('.h', '')}: `}${f.group}`; if (!names.has(g)) names.set(g, []); names.get(g).push({ kind: 'function', name: f.name, doc: f.doc }); }
  names.set(GROUPS.structs, d.structs.map((s) => ({ kind: 'struct', name: s.name, doc: s.doc })));
  names.set(GROUPS.enums, d.enums.map((e) => ({ kind: 'enum', name: e.name, doc: e.doc })));
  names.set(GROUPS.colors, d.colors.map(([name]) => ({ kind: 'color', name, doc: '' })));
  return [...names].map(([title, items]) => ({ title, items }));
});

const results = computed(() => {
  const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const scored = [];
  for (const g of everything.value) {
    for (const item of g.items) {
      const name = item.name.toLowerCase();
      const all = `${name} ${item.doc.toLowerCase()}`;
      let extra = '';
      if (item.kind === 'enum') extra = lookup(item.name).values.map((v) => v[0].toLowerCase()).join(' ');
      if (!words.every((w) => all.includes(w) || extra.includes(w))) continue;
      const joined = words.join('');
      scored.push([name === joined ? 0 : name.startsWith(joined) ? 1 : words.every((w) => name.includes(w)) ? 2 : extra && words.every((w) => extra.includes(w)) ? 3 : 4, item]);
    }
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, 120).map(([, item]) => item);
});

const details = computed(() => (open.value ? lookup(open.value) : null));
const color = (name) => { const c = lookup(name); return c?.rgba ? `rgb(${c.rgba.slice(0, 3).join(' ')} / ${c.rgba[3] / 255})` : ''; };
const canInsert = computed(() => isCode(tabs.active));

function insert(name) {
  const d = lookup(name);
  if (!editor.code?.path) return;
  editor.code.insert(d?.kind === 'function' ? `${name}(${d.params.map((p) => p[1]).join(', ')})${/^(void|bool)$/.test(d.ret) ? ';' : ''}` : name);
  emit('opened');
}
async function choose(name) {
  open.value = open.value === name ? '' : name;
  used.value = [];
  if (!open.value) return;
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(' ').filter((w) => w.length > 3 && !/^(load|draw|image|begin|unload|check|from|with|update)$/.test(w));
  used.value = words.length ? (await examples()).filter((e) => words.some((w) => e.title.toLowerCase().includes(w))).slice(0, 4) : [];
}

onMounted(() => {
  reference.search = (name) => {
    if (name) {
      const d = lookup(name);
      query.value = d?.kind === 'value' ? d.enum : name;
      open.value = '';
      choose(d?.kind === 'value' ? d.enum : name);
      nextTick(() => list.value?.querySelector('[aria-expanded=true]')?.scrollIntoView({ block: 'nearest' }));
    } else nextTick(() => { input.value?.focus(); input.value?.select(); });
  };
});
onBeforeUnmount(() => { reference.search = null; });
</script>

<template>
  <section class="panel reference">
    <header class="panel-head"><h2>raylib {{ docs?.version }}</h2></header>
    <div class="search-fields">
      <div class="input-row">
        <input ref="input" v-model="query" class="input" placeholder="Search raylib" aria-label="Search raylib" spellcheck="false">
        <button v-if="query" type="button" class="icon-btn small" aria-label="Clear" @click="query = ''; input.focus()"><X :size="14" /></button>
      </div>
    </div>
    <div ref="list" class="ref-list">
      <template v-for="g in results ? [{ title: '', items: results }] : everything" :key="g.title">
        <button v-if="g.title" type="button" class="ref-group" :aria-expanded="group === g.title" @click="group = group === g.title ? '' : g.title">{{ g.title }}<span class="count">{{ g.items.length }}</span></button>
        <template v-if="!g.title || group === g.title">
          <div v-for="item in g.items" :key="item.name" class="ref-item">
            <button type="button" :aria-expanded="open === item.name" @click="choose(item.name)">
              <code><span v-if="item.kind === 'color'" class="cm-swatch" :style="{ backgroundColor: color(item.name) }" />{{ item.name }}</code>
              <span v-if="item.doc && open !== item.name">{{ item.doc }}</span>
            </button>
            <div v-if="open === item.name && details" class="ref-details">
              <code v-if="details.kind === 'function'" class="doc-sig">{{ signature(details) }}</code>
              <p v-if="details.doc">{{ details.doc }}</p>
              <dl v-if="details.fields"><template v-for="f in details.fields" :key="f[1]"><dt><code>{{ param(f) }}</code></dt><dd>{{ f[2] }}</dd></template></dl>
              <dl v-if="details.values"><template v-for="v in details.values" :key="v[0]"><dt><button type="button" class="link" :disabled="!canInsert" title="Insert" @click="insert(v[0])"><code>{{ v[0] }}</code></button></dt><dd>{{ v[2] }}</dd></template></dl>
              <p v-if="details.rgba"><code>{ {{ details.rgba.join(', ') }} }</code></p>
              <div class="ref-actions">
                <button v-if="canInsert" type="button" class="btn small" @click="insert(item.name)">Insert</button>
              </div>
              <template v-if="used.length">
                <p class="ref-sub">Examples</p>
                <button v-for="e in used" :key="e.id" type="button" class="link" @click="newFromExample(e)">{{ e.title }}</button>
              </template>
            </div>
          </div>
        </template>
      </template>
      <p v-if="results && !results.length" class="empty">Nothing in raylib matches “{{ query }}”.</p>
    </div>
  </section>
</template>
