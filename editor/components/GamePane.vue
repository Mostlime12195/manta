<script setup>
import { computed, onMounted, ref } from 'vue';
import { Camera, Circle, Maximize, Play, RectangleHorizontal, Square, Volume2, VolumeX } from '@lucide/vue';
import { compiler, loadCompiler } from '../compiler.js';
import { keyLabel } from '../dom.js';
import { focusGame, fullscreen, game, runGame, running, setHost, supported, takePicture, toggleRecording } from '../game.js';
import { settings } from '../settings.js';
import { showMenu } from '../ui.js';

const host = ref(null);
onMounted(() => setHost(host.value));

const progress = computed(() => (compiler.total ? compiler.got / compiler.total : 0));
const downloading = computed(() => compiler.state === 'loading' && compiler.total > 0 && compiler.got < compiler.total);
const waiting = computed(() => game.state === 'building');

const SCALES = [['fit', 'Fit'], ['pixel', 'Whole pixels'], ['actual', 'Actual size']];
function scaleMenu(e) {
  showMenu(e.currentTarget, SCALES.map(([id, label]) => ({ label, checked: settings.scaling === id, action: () => { settings.scaling = id; } })));
}
</script>

<template>
  <section class="game-pane" aria-label="Game">
    <header class="game-bar">
      <span class="game-title">{{ game.title || 'Game' }}</span>
      <span v-if="game.width && running()" class="game-size">{{ game.width }} × {{ game.height }}</span>
      <span class="spacer" />
      <button type="button" class="icon-btn small" :title="`Size: ${SCALES.find((s) => s[0] === settings.scaling)[1]}`" aria-label="Size of the game" @click="scaleMenu"><RectangleHorizontal :size="15" /></button>
      <button type="button" class="icon-btn small" :title="settings.muted ? 'Turn the sound on' : 'Turn the sound off'" :aria-label="settings.muted ? 'Turn the sound on' : 'Turn the sound off'" @click="settings.muted = !settings.muted"><VolumeX v-if="settings.muted" :size="15" /><Volume2 v-else :size="15" /></button>
      <button type="button" class="icon-btn small" :disabled="!running()" title="Take a screenshot" aria-label="Take a screenshot" @click="takePicture"><Camera :size="15" /></button>
      <button type="button" class="icon-btn small" :class="{ recording: game.recording }" :disabled="!running()" :title="game.recording ? 'Stop recording' : 'Record a video'" :aria-label="game.recording ? 'Stop recording' : 'Record a video'" @click="toggleRecording"><Square v-if="game.recording" :size="13" fill="currentColor" /><Circle v-else :size="13" fill="currentColor" /></button>
      <button type="button" class="icon-btn small" :disabled="!running()" title="Full screen" aria-label="Full screen" @click="fullscreen"><Maximize :size="15" /></button>
    </header>
    <div class="game-body" @pointerdown="running() && focusGame()">
      <div ref="host" class="game-host" />
      <div v-if="!supported" class="game-message">
        <p class="strong">This browser can't run the games yet</p>
        <p>They need WebAssembly stack switching (JSPI). Chrome and Edge have it from version 137, Firefox from 153, and Safari from 27.</p>
      </div>
      <div v-else-if="compiler.state === 'failed' && !running()" class="game-message">
        <p class="strong">The compiler could not be loaded</p>
        <p>{{ compiler.error }}</p>
        <button type="button" class="btn" @click="loadCompiler">Try again</button>
      </div>
      <div v-else-if="waiting || (downloading && !running())" class="game-message">
        <template v-if="downloading">
          <p class="strong">Downloading the compiler</p>
          <p>{{ (compiler.got / 1e6).toFixed(1) }} of {{ (compiler.total / 1e6).toFixed(1) }} MB. The browser keeps it for next time.</p>
          <progress :value="progress" max="1" />
          <button v-if="!waiting" type="button" class="btn" @click="runGame"><Play :size="13" fill="currentColor" /><span>Run</span></button>
        </template>
        <p v-else-if="waiting" class="delayed">Compiling…</p>
      </div>
      <div v-else-if="game.state === 'empty'" class="game-message">
        <button type="button" class="btn big" @click="runGame"><Play :size="15" fill="currentColor" /><span>Run</span><kbd>{{ keyLabel('F5') }}</kbd></button>
      </div>
      <div v-else-if="game.state === 'failed'" class="game-message">
        <p class="strong">The game was not started</p>
        <p>{{ game.message || 'The list of problems says what to change.' }}</p>
      </div>
    </div>
  </section>
</template>
