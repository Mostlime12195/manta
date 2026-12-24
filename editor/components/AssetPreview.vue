<script setup>
// Images, sounds and fonts, and the size of everything else.
import { onBeforeUnmount, ref } from 'vue';
import { download, formatBytes, toBytes } from '../dom.js';
import { baseName, extension, kindOf } from '../file-types.js';
import { files } from '../project.js';

const props = defineProps({ path: { type: String, required: true } });
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg', flac: 'audio/flac' };
const bytes = toBytes(files.get(props.path));
const kind = kindOf(props.path, bytes);
const blob = new Blob([bytes], { type: TYPES[extension(props.path)] || '' });
const url = URL.createObjectURL(blob);
const size = ref('');
const family = `preview-${Math.random().toString(36).slice(2)}`;
const fontReady = ref(false);
let face = null;
if (kind === 'font') {
  face = new FontFace(family, bytes);
  face.load().then(() => { document.fonts.add(face); fontReady.value = true; }, () => {});
}
const use = {
  image: `Texture2D texture = LoadTexture("${props.path}");`,
  audio: bytes.length > 500000 || !/\.wav$/i.test(props.path) ? `Music music = LoadMusicStream("${props.path}");` : `Sound sound = LoadSound("${props.path}");`,
  font: `Font font = LoadFontEx("${props.path}", 32, 0, 0);`,
}[kind] || (/\.(obj|gltf|glb|iqm|m3d|vox)$/i.test(props.path) ? `Model model = LoadModel("${props.path}");` : '');
const copied = ref(false);
async function copy() { await navigator.clipboard.writeText(use); copied.value = true; setTimeout(() => { copied.value = false; }, 1500); }

onBeforeUnmount(() => { URL.revokeObjectURL(url); if (face) document.fonts.delete(face); });
</script>

<template>
  <div class="preview" :class="kind">
    <div class="preview-body">
      <img v-if="kind === 'image'" :src="url" :alt="baseName(path)" @load="size = `${$event.target.naturalWidth} × ${$event.target.naturalHeight}, `; $event.target.classList.toggle('pixel', $event.target.naturalWidth < 200)">
      <audio v-else-if="kind === 'audio'" controls :src="url" />
      <div v-else-if="kind === 'font' && fontReady" class="font-sample" :style="{ fontFamily: family }">
        <p style="font-size: 40px">{{ baseName(path) }}</p><p style="font-size: 24px">ABCDEFGHIJKLMNOPQRSTUVWXYZ</p><p style="font-size: 24px">abcdefghijklmnopqrstuvwxyz</p><p style="font-size: 24px">0123456789 .,:;!?()[]{}+-*/=</p>
      </div>
      <p v-else class="empty">This kind of file has no preview.</p>
    </div>
    <footer>
      <span>{{ size }}{{ formatBytes(bytes.length) }}</span>
      <code v-if="use">{{ use }}</code>
      <button v-if="use" type="button" class="btn small" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button>
      <button type="button" class="btn small" @click="download(blob, baseName(path))">Download</button>
    </footer>
  </div>
</template>
