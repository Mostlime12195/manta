<script setup>
import { CodeXml, Files, Gamepad2, SquareTerminal } from '@lucide/vue';
import { problemCounts } from '../compiler.js';

const view = defineModel({ type: String, required: true });
const VIEWS = [['files', 'Files', Files], ['code', 'Code', CodeXml], ['game', 'Game', Gamepad2], ['console', 'Console', SquareTerminal]];
</script>

<template>
  <nav class="phone-bar" aria-label="Views">
    <button v-for="[id, label, icon] in VIEWS" :key="id" type="button" :aria-pressed="view === id" @click="view = id">
      <component :is="icon" :size="19" /><span>{{ label }}</span>
      <span v-if="id === 'console' && problemCounts.errors" class="dot" />
    </button>
  </nav>
</template>
