<script setup>
const PARTS = [
  ['raylib and raygui', 'https://www.raylib.com', 'Ramon Santamaria and contributors, zlib license'],
  ['Clang and LLD', 'https://llvm.org', 'LLVM, built for the web by YoWASP, Apache 2.0 license'],
  ['Emscripten', 'https://emscripten.org', 'MIT license'],
  ['CodeMirror, Vue and fflate', 'https://codemirror.net', 'MIT license'],
  ['Lucide', 'https://lucide.dev', 'ISC license'],
  ['Inter and JetBrains Mono', 'https://rsms.me/inter/', 'SIL Open Font License'],
];
</script>

<template>
  <div class="stack">
    <p class="dialog-text">Manta compiles and runs raylib games in the browser. Your projects stay on this computer, in the browser's storage.</p>
    <p class="dialog-text">Manta is not an official raylib project.</p>
    <dl class="keys-list"><div v-for="[name, url, by] in PARTS" :key="name"><dt><a :href="url" target="_blank" rel="noopener">{{ name }}</a></dt><dd class="field-hint">{{ by }}</dd></div></dl>
    <p><a href="https://github.com/Mostlime12195/manta" target="_blank" rel="noopener">Source code</a></p>
  </div>
</template>
