<script setup>
import { settings } from '../settings.js';
import FileTree from './FileTree.vue';
import ReferencePanel from './ReferencePanel.vue';
import SearchPanel from './SearchPanel.vue';

defineProps({ phone: Boolean });
defineEmits(['opened']);
const TABS = [['files', 'Files'], ['search', 'Search'], ['reference', 'Reference']];
</script>

<template>
  <aside class="side">
    <div v-if="phone" class="tabs-row" role="tablist">
      <button v-for="[id, label] in TABS" :key="id" type="button" role="tab" :aria-selected="(settings.side || 'files') === id" @click="settings.side = id">{{ label }}</button>
    </div>
    <FileTree v-show="(settings.side || 'files') === 'files'" @opened="$emit('opened')" />
    <SearchPanel v-if="settings.side === 'search'" @opened="$emit('opened')" />
    <ReferencePanel v-if="settings.side === 'reference'" @opened="$emit('opened')" />
  </aside>
</template>
