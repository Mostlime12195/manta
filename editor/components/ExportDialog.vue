<script setup>
import { inject, ref } from 'vue';
import { Archive, FileCode, Globe, Monitor } from '@lucide/vue';
import { exportDesktop, exportHtml, exportProject, exportWeb } from '../exporter.js';

const dialog = inject('dialog');
const CHOICES = [
  { id: 'web', icon: Globe, name: 'Web page', text: 'A zip that you can upload to itch.io or to your own site.', run: exportWeb },
  { id: 'html', icon: FileCode, name: 'One HTML file', text: 'Opens in a browser without a server.', run: exportHtml },
  { id: 'desktop', icon: Monitor, name: 'Desktop project', text: 'Your code with a CMakeLists.txt, to build for Windows, macOS or Linux.', run: exportDesktop },
  { id: 'zip', icon: Archive, name: 'Project files', text: 'A zip of the project as it is, which you can import again.', run: exportProject },
];
const busy = ref('');
const error = ref('');
async function choose(c) {
  busy.value = c.id;
  error.value = '';
  try { await c.run(); dialog.finish('done'); } catch (e) { error.value = e.message; }
  busy.value = '';
}
</script>

<template>
  <div class="choices">
    <button v-for="c in CHOICES" :key="c.id" type="button" class="choice" :disabled="!!busy" @click="choose(c)">
      <component :is="c.icon" :size="18" /><span><strong>{{ c.name }}</strong><small>{{ busy === c.id ? 'Compiling and packing…' : c.text }}</small></span>
    </button>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>
