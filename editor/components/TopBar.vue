<script setup>
import { ref } from 'vue';
import { ChevronDown, CircleStop, Download, FolderOpen, Menu, Pause, Play, Settings, Share2, SkipForward, StepForward } from '@lucide/vue';
import { askDeleteProject, askRenameProject, menuItem, showExport, showProjects, showSettings, showShare } from '../actions.js';
import { keyLabel } from '../dom.js';
import { game, runGame, running, stopGame, togglePause, stepFrame } from '../game.js';
import { openProject, project } from '../project.js';
import { listProjects } from '../db.js';
import { showMenu } from '../ui.js';

defineProps({ phone: Boolean });

function mainMenu(e) {
  showMenu(e.currentTarget, [
    menuItem('new-project'), menuItem('open-project'), menuItem('examples'), '-',
    menuItem('new-file'), menuItem('new-sprite'), menuItem('new-sound'), menuItem('new-music'), menuItem('add-files'), '-',
    menuItem('export'), menuItem('share'), '-',
    menuItem('palette'), menuItem('reference'), menuItem('project-settings'), menuItem('settings'), menuItem('about'),
  ]);
}
async function projectMenu(e) {
  const at = e.currentTarget;
  const recent = (await listProjects()).filter((p) => p.id !== project.id).slice(0, 8);
  showMenu(at, [
    { label: 'Rename', action: askRenameProject },
    { label: 'Delete', danger: true, action: () => askDeleteProject({ id: project.id, name: project.name }) },
    '-',
    ...(recent.length ? [{ heading: 'Recent projects' }, ...recent.map((p) => ({ label: p.name, action: () => openProject(p.id) })), '-'] : []),
    menuItem('new-project'), menuItem('open-project', { label: 'All projects' }),
  ]);
}
</script>

<template>
  <header class="topbar">
    <button type="button" class="icon-btn" aria-label="Menu" title="Menu" @click="mainMenu"><Menu :size="17" /></button>
    <button type="button" class="project-name" title="Projects" @click="projectMenu">
      <span>{{ project.name || 'Manta' }}</span><ChevronDown :size="14" />
    </button>

    <div class="run-buttons" role="group" aria-label="Run">
      <button type="button" class="btn run" :disabled="game.state === 'building'" :title="`Run (${keyLabel('F5')} or ${keyLabel('Mod+Enter')})`" @click="runGame">
        <Play :size="14" fill="currentColor" /><span>{{ running() || game.state === 'crashed' || game.state === 'ended' ? 'Run again' : 'Run' }}</span>
      </button>
      <button type="button" class="icon-btn" :disabled="!running()" :title="game.state === 'paused' ? 'Continue (F6)' : 'Pause (F6)'" :aria-label="game.state === 'paused' ? 'Continue' : 'Pause'" @click="togglePause">
        <StepForward v-if="game.state === 'paused'" :size="16" /><Pause v-else :size="16" />
      </button>
      <button v-if="game.state === 'paused'" type="button" class="icon-btn" title="Next frame (F10)" aria-label="Next frame" @click="stepFrame"><SkipForward :size="16" /></button>
      <button type="button" class="icon-btn" :disabled="game.state === 'empty'" title="Stop (Shift+F5)" aria-label="Stop" @click="stopGame"><CircleStop :size="16" /></button>
    </div>

    <div class="topbar-end">
      <template v-if="!phone">
        <button type="button" class="btn ghost" @click="showProjects('projects')"><FolderOpen :size="15" /><span>Projects</span></button>
        <button type="button" class="btn ghost" @click="showShare"><Share2 :size="15" /><span>Share</span></button>
        <button type="button" class="btn ghost" @click="showExport"><Download :size="15" /><span>Export</span></button>
      </template>
      <button type="button" class="icon-btn" title="Settings" aria-label="Settings" @click="showSettings()"><Settings :size="16" /></button>
    </div>
  </header>
</template>
