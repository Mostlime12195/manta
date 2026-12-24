<script setup>
import { computed } from 'vue';
import { CircleX, TriangleAlert } from '@lucide/vue';
import { openPalette, runCommand } from '../actions.js';
import { compiler, problemCounts } from '../compiler.js';
import { cursor } from '../cursor.js';
import { docs } from '../docs.js';
import { formatBytes } from '../dom.js';
import { game, running } from '../game.js';
import { settings } from '../settings.js';
import { tabs } from '../project.js';

const status = computed(() => {
  if (compiler.state === 'loading') return compiler.total && compiler.got < compiler.total ? `Downloading the compiler: ${Math.round((compiler.got / compiler.total) * 100)}%` : 'Starting the compiler';
  if (compiler.state === 'failed') return 'The compiler could not be loaded';
  if (game.state === 'building') return 'Compiling';
  if (running() && game.stale) return 'Changed since the last run';
  return game.ms ? `Compiled in ${game.ms < 995 ? `${Math.max(1, Math.round(game.ms))} ms` : `${(game.ms / 1000).toFixed(1)} s`}` : '';
});
function showProblems() { settings.bottomTab = 'problems'; settings.bottomOpen = true; }
</script>

<template>
  <footer class="status">
    <button type="button" :title="`${problemCounts.errors} errors, ${problemCounts.warnings} warnings`" @click="showProblems">
      <CircleX :size="13" :class="{ error: problemCounts.errors }" />{{ problemCounts.errors }}<TriangleAlert :size="13" :class="{ warning: problemCounts.warnings }" />{{ problemCounts.warnings }}
    </button>
    <span role="status">{{ status }}</span>
    <span class="spacer" />
    <span v-if="running()" :title="`The longest frame took ${game.longest.toFixed(1)} ms`">{{ Math.round(game.fps) }} fps</span>
    <span v-if="running()" title="Memory of the game">{{ formatBytes(game.memory) }}</span>
    <button v-if="tabs.active" type="button" title="Go to line" @click="openPalette(':')">{{ cursor.selected ? `${cursor.selected} selected` : `Line ${cursor.line}, column ${cursor.column}` }}</button>
    <button type="button" title="raylib reference" @click="runCommand('reference')">raylib {{ docs?.version }}</button>
  </footer>
</template>
