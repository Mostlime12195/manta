// The user's settings, kept in this browser.
import { reactive, watch } from 'vue';

export const DEFAULTS = {
  theme: 'system', // system | light | dark
  fontSize: 14,
  tabSize: 4,
  insertSpaces: true,
  wordWrap: false,
  lineNumbers: true,
  showWhitespace: false,
  closeBrackets: true,
  autocomplete: true,
  hoverDocs: true,
  signatureHelp: true,
  liveCheck: true,
  colorSwatches: true,
  formatOnSave: false,
  formatStyle: 'raylib', // raylib | LLVM | Google | Microsoft | WebKit
  restartOnSave: false,
  clearConsole: true,
  engineLog: false,
  checks: true,
  scaling: 'fit', // fit | pixel | actual
  muted: false,
  // The layout
  side: 'files', // files | search | reference | '' (closed)
  sideWidth: 230,
  gameWidth: 0.44,
  gameOpen: true,
  bottomHeight: 190,
  bottomOpen: true,
  bottomTab: 'console',
  welcomed: false,
};

const KEY = 'manta.settings';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* none yet */ }

export const settings = reactive({ ...DEFAULTS, ...saved });

watch(settings, () => {
  const changed = Object.fromEntries(Object.entries(settings).filter(([k, v]) => k in DEFAULTS && v !== DEFAULTS[k]));
  try { localStorage.setItem(KEY, JSON.stringify(changed)); } catch { /* full, or blocked */ }
});

export function resetSettings() {
  const layout = ['side', 'sideWidth', 'gameWidth', 'gameOpen', 'bottomHeight', 'bottomOpen', 'bottomTab', 'welcomed'];
  for (const [k, v] of Object.entries(DEFAULTS)) if (!layout.includes(k)) settings[k] = v;
}

const light = matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme === 'system' ? (light.matches ? 'light' : 'dark') : settings.theme;
}
watch(() => settings.theme, applyTheme, { immediate: true });
light.addEventListener('change', applyTheme);
watch(() => settings.fontSize, (n) => document.documentElement.style.setProperty('--editor-font-size', `${n}px`), { immediate: true });
