<script setup>
import { onMounted, ref } from 'vue';
import { formatBytes } from '../dom.js';
import { shareLink } from '../share.js';

const link = ref('');
const copied = ref(false);
const input = ref(null);
onMounted(() => { link.value = shareLink(); });
async function copy() {
  try { await navigator.clipboard.writeText(link.value); } catch { input.value.select(); document.execCommand('copy'); }
  copied.value = true;
}
</script>

<template>
  <div class="stack">
    <p class="dialog-text">Whoever opens this link gets a copy of the project as it is now. The files are in the link itself: nothing is uploaded.</p>
    <div class="input-row">
      <input ref="input" class="input" readonly :value="link" aria-label="Link" @focus="$event.target.select()">
      <button type="button" class="btn primary" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button>
    </div>
    <p v-if="link.length > 30000" class="field-hint">The link is {{ formatBytes(link.length) }} long, because the project has large files. Some apps cut long links off. A zip from Export always works.</p>
  </div>
</template>
