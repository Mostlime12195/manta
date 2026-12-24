<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { COMMANDS } from '../actions.js';
import { keyLabel } from '../dom.js';
import { config, project, renameProject, setConfig } from '../project.js';
import { resetSettings, settings } from '../settings.js';

const props = defineProps({ start: { type: String, default: 'editor' } });
const PAGES = [['editor', 'Editor'], ['project', 'This project'], ['keys', 'Keyboard']];
const page = ref(props.start);

const EDITOR = [
  ['Look', [
    { key: 'theme', label: 'Theme', options: [['system', 'Same as the system'], ['light', 'Light'], ['dark', 'Dark']] },
    { key: 'fontSize', label: 'Font size', min: 9, max: 32 },
    { key: 'lineNumbers', label: 'Line numbers' },
    { key: 'wordWrap', label: 'Wrap long lines' },
    { key: 'showWhitespace', label: 'Show spaces and tabs' },
    { key: 'colorSwatches', label: 'Show colors next to their code' },
  ]],
  ['Typing', [
    { key: 'tabSize', label: 'Width of a tab', options: [[2, '2'], [4, '4'], [8, '8']] },
    { key: 'insertSpaces', label: 'Tab key types spaces' },
    { key: 'closeBrackets', label: 'Close brackets and quotes' },
    { key: 'autocomplete', label: 'Suggest while typing' },
    { key: 'signatureHelp', label: 'Show the parameters of a function while typing' },
    { key: 'hoverDocs', label: 'Show documentation under the pointer' },
    { key: 'liveCheck', label: 'Check the code while typing' },
    { key: 'formatStyle', label: 'Format style', options: [['raylib', 'raylib'], ['LLVM', 'LLVM'], ['Google', 'Google'], ['Microsoft', 'Microsoft'], ['WebKit', 'WebKit']], hint: 'A .clang-format file in the project comes first.' },
    { key: 'formatOnSave', label: 'Format when saving' },
  ]],
  ['Running', [
    { key: 'checks', label: 'Safety checks', hint: 'The console names the line of a null pointer, an index outside an array or a division by zero. Exported games don\'t have them.' },
    { key: 'restartOnSave', label: 'Run again when saving' },
    { key: 'clearConsole', label: 'Clear the console when running' },
    { key: 'scaling', label: 'Size of the game', options: [['fit', 'Fit the pane'], ['pixel', 'Whole pixels'], ['actual', 'Actual size']] },
  ]],
];

const form = reactive({
  name: project.name, title: config.value.title || '', sources: (config.value.sources || []).join(' '), defines: (config.value.defines || []).join(' '), args: (config.value.args || []).join(' '),
  optimize: config.value.optimize || '', cStandard: config.value.cStandard || '', cppStandard: config.value.cppStandard || '', warnings: config.value.warnings || '',
});
const words = (s) => s.split(/[\s,]+/).filter(Boolean);
watch(form, () => {
  if (form.name.trim() && form.name !== project.name) renameProject(form.name.trim());
  setConfig({ title: form.title, sources: words(form.sources), defines: words(form.defines), args: words(form.args), optimize: form.optimize, cStandard: form.cStandard, cppStandard: form.cppStandard, warnings: form.warnings });
});
const withKeys = computed(() => COMMANDS.filter((c) => c.keys));
</script>

<template>
  <div class="pages">
    <nav role="tablist" aria-label="Settings">
      <button v-for="[id, label] in PAGES" :key="id" type="button" role="tab" :aria-selected="page === id" @click="page = id">{{ label }}</button>
    </nav>

    <div v-if="page === 'editor'" class="settings-page">
      <template v-for="[heading, list] in EDITOR" :key="heading">
        <h3>{{ heading }}</h3>
        <label v-for="s in list" :key="s.key" class="setting">
          <span>{{ s.label }}<small v-if="s.hint">{{ s.hint }}</small></span>
          <select v-if="s.options" v-model="settings[s.key]" class="input"><option v-for="[v, label] in s.options" :key="v" :value="v">{{ label }}</option></select>
          <input v-else-if="s.min" class="input" type="number" :min="s.min" :max="s.max" :value="settings[s.key]" @change="settings[s.key] = Math.min(s.max, Math.max(s.min, +$event.target.value || 14))">
          <input v-else v-model="settings[s.key]" type="checkbox">
        </label>
      </template>
      <div class="setting"><span /><button type="button" class="btn" @click="resetSettings">Reset to defaults</button></div>
    </div>

    <div v-else-if="page === 'project'" class="settings-page">
      <label class="setting"><span>Project name</span><input v-model.lazy="form.name" class="input" spellcheck="false"></label>
      <label class="setting"><span>Title of the game<small>For exported games.</small></span><input v-model.lazy="form.title" class="input" :placeholder="project.name"></label>
      <h3>Compiler</h3>
      <label class="setting"><span>Optimization<small>A game that you export always gets the best one, unless you choose here.</small></span>
        <select v-model="form.optimize" class="input"><option value="">Automatic</option><option value="0">None (-O0)</option><option value="1">Some (-O1)</option><option value="2">Fast (-O2)</option><option value="3">Fastest (-O3)</option><option value="s">Small (-Os)</option></select></label>
      <label class="setting"><span>C version</span>
        <select v-model="form.cStandard" class="input"><option value="">C17</option><option value="c99">C99</option><option value="c11">C11</option><option value="c23">C23</option></select></label>
      <label class="setting"><span>C++ version</span>
        <select v-model="form.cppStandard" class="input"><option value="">C++20</option><option value="c++11">C++11</option><option value="c++14">C++14</option><option value="c++17">C++17</option><option value="c++23">C++23</option></select></label>
      <label class="setting"><span>Warnings</span>
        <select v-model="form.warnings" class="input"><option value="">Usual</option><option value="all">More</option><option value="none">None</option></select></label>
      <label class="setting"><span>Defines<small>With spaces between them, such as DEBUG SPEED=2</small></span><input v-model.lazy="form.defines" class="input" spellcheck="false"></label>
      <label class="setting"><span>Files to compile<small>All .c and .cpp files, if this is empty.</small></span><input v-model.lazy="form.sources" class="input" spellcheck="false"></label>
      <label class="setting"><span>Arguments for main</span><input v-model.lazy="form.args" class="input" spellcheck="false"></label>
      <p class="field-hint">These are kept in manta.json.</p>
    </div>

    <div v-else class="keys-list">
      <div v-for="c in withKeys" :key="c.id"><span>{{ c.label }}</span><kbd>{{ keyLabel(c.keys) }}</kbd></div>
    </div>
  </div>
</template>
