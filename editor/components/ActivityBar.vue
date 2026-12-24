<script setup>
import { BookOpen, Files, Search } from '@lucide/vue';
import { settings } from '../settings.js';
import { keyLabel } from '../dom.js';
import { nextTick } from 'vue';
import { reference, searchPanel } from '../actions.js';

const VIEWS = [
  { id: 'files', label: 'Files', icon: Files, keys: 'Mod+B' },
  { id: 'search', label: 'Search', icon: Search, keys: 'Mod+Shift+F' },
  { id: 'reference', label: 'raylib reference', icon: BookOpen, keys: 'F1' },
];
function choose(id) {
  settings.side = settings.side === id ? '' : id;
  if (settings.side === 'search') nextTick(() => searchPanel.focus?.(''));
  if (settings.side === 'reference') nextTick(() => reference.search?.(null));
}
</script>

<template>
  <nav class="activity" aria-label="Side bar">
    <button v-for="v in VIEWS" :key="v.id" type="button" :aria-pressed="settings.side === v.id" :aria-label="v.label" :title="`${v.label} (${keyLabel(v.keys)})`" @click="choose(v.id)">
      <component :is="v.icon" :size="19" />
    </button>
  </nav>
</template>
