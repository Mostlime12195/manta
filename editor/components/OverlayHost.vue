<script setup>
import { X } from '@lucide/vue';
import { dismissToast, overlays } from '../ui.js';
import CommandPalette from './CommandPalette.vue';
import DialogBox from './DialogBox.vue';
import PopupMenu from './PopupMenu.vue';

function act(t) {
  dismissToast(t);
  t.action.run();
}
</script>

<template>
  <DialogBox v-for="d in overlays.dialogs" :key="d.id" :dialog="d" />
  <CommandPalette v-if="overlays.palette" :key="overlays.palette.id" :start="overlays.palette.text" />
  <PopupMenu v-if="overlays.menu" :key="overlays.menu.id" :menu="overlays.menu" />
  <div class="toasts" aria-live="polite">
    <div v-for="t in overlays.toasts" :key="t.id" class="toast" :class="t.type">
      <span>{{ t.message }}</span>
      <button v-if="t.action" type="button" class="btn small" @click="act(t)">{{ t.action.label }}</button>
      <button type="button" class="icon-btn small" aria-label="Dismiss" @click="dismissToast(t)"><X :size="13" /></button>
    </div>
  </div>
</template>
