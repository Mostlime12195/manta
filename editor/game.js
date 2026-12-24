// Building and running the game, in the player's page in a frame.
import { reactive, watch } from 'vue';
import { build, buildOptions, compiler, loadCompiler, problems, setProblems, symbolize } from './compiler.js';
import { clearConsole, print } from './console.js';
import { download, toBytes } from './dom.js';
import { config, files, flush, onFiles, project, writeFile, freeName } from './project.js';
import { prebuilt } from './prebuilt.js';
import { settings } from './settings.js';
import { toast } from './ui.js';

// empty | building | running | paused | ended | crashed | failed
export const game = reactive({ state: 'empty', fps: 0, longest: 0, memory: 0, width: 0, height: 0, title: '', recording: false, ms: 0, message: '', stale: false });
export const supported = 'Suspending' in WebAssembly;

let host = null; // the element that holds the frame
let frame = null;
let run = 0; // counts the runs: messages of an older one are ignored
let reveal = () => {}; // opens the file of a crash

export function setHost(el) { host = el; }
export function onReveal(fn) { reveal = fn; }
const post = (message) => frame?.contentWindow?.postMessage(message, location.origin);

let engine = null;
function loadEngine() {
  engine ??= import('../toolchain/pack.js').then(({ fetchGzip }) => fetchGzip('player/engine.wasm.gz', { headers: { 'Content-Type': 'application/wasm' } })).then((r) => WebAssembly.compileStreaming(r));
  engine.catch(() => { engine = null; });
  return engine;
}

export function preload() {
  if (!supported) return;
  loadEngine().catch(() => {});
  loadCompiler();
}

export const running = () => game.state === 'running' || game.state === 'paused';

export async function runGame() {
  if (!supported) { game.state = 'failed'; game.message = 'unsupported'; return; }
  const mine = ++run;
  removeFrame();
  Object.assign(game, { state: 'building', fps: 0, recording: false, title: '', message: '' });
  settings.gameOpen = true;
  if (settings.clearConsole) clearConsole();
  flush();
  let result;
  try {
    // The starters and examples come compiled: they run while the compiler is still on its way.
    const ready = compiler.state !== 'ready' && (await prebuilt(files, buildOptions()));
    result = ready ? { ok: true, module: ready, diagnostics: [], ms: 0 } : await build();
  } catch (e) {
    if (mine !== run) return;
    game.state = 'failed';
    game.message = e.message;
    print('error', e.message);
    return;
  }
  if (mine !== run) return;
  setProblems(result.diagnostics);
  game.ms = result.ms;
  if (!result.ok) {
    game.state = 'failed';
    game.message = '';
    const n = result.diagnostics.filter((d) => d.severity === 'error').length;
    print('error', `The game was not started: ${n} ${n === 1 ? 'error' : 'errors'}.`);
    for (const d of result.diagnostics.filter((x) => x.severity === 'error').slice(0, 20)) print('error', `${d.path ? `${d.path}${d.line ? `:${d.line}:${d.column}` : ''}: ` : ''}${d.message}`);
    settings.bottomTab = 'problems';
    settings.bottomOpen = true;
    const first = result.diagnostics.find((d) => d.severity === 'error' && d.path && d.line);
    if (first) reveal(first.path, first.line, first.column);
    return;
  }
  let engineModule;
  try { engineModule = await loadEngine(); } catch (e) { game.state = 'failed'; game.message = e.message; return; }
  if (mine !== run) return;
  game.stale = false;
  startFrame({
    module: result.module,
    engine: engineModule,
    files: new Map([...files].map(([p, d]) => [p, toBytes(d)])),
    title: config.value.title || project.name,
    saveKey: project.id,
    args: config.value.args,
  });
}

function startFrame(data) {
  frame = document.createElement('iframe');
  frame.title = 'The game';
  frame.allow = 'fullscreen; gamepad; autoplay; clipboard-read; clipboard-write; microphone';
  frame.src = 'player/player.html';
  frame.start = data;
  host.append(frame);
}

function removeFrame() {
  frame?.remove();
  frame = null;
}

export function stopGame() {
  run++;
  removeFrame();
  Object.assign(game, { state: 'empty', recording: false, fps: 0 });
}

export function togglePause() {
  if (!running()) return;
  post({ type: 'pause', on: game.state === 'running' });
}
export function stepFrame() {
  if (game.state === 'running') togglePause();
  post({ type: 'step' });
}
export const takePicture = () => post({ type: 'picture' });
export const toggleRecording = () => post({ type: 'record', on: !game.recording });
export const fullscreen = () => { frame?.focus(); post({ type: 'fullscreen' }); };
export const focusGame = () => { frame?.focus(); post({ type: 'focus' }); };

watch(() => settings.scaling, (scaling) => post({ type: 'scaling', scaling }));
watch(() => settings.muted, (on) => post({ type: 'mute', on }));

onFiles((path) => {
  if (!path) stopGame();
  else if (running()) game.stale = true;
});

const keyHandlers = new Set();
export function onGameKey(fn) { keyHandlers.add(fn); }

addEventListener('message', async (e) => {
  if (!frame || e.source !== frame.contentWindow || !e.data?.manta) return;
  const m = e.data;
  const mine = run;
  switch (m.type) {
    case 'ready':
      post({ type: 'run', game: frame.start, scaling: settings.scaling, muted: settings.muted });
      frame.start = null;
      break;
    case 'state':
      game.state = 'running';
      if (!document.activeElement?.closest?.('.cm-editor, input, textarea') || matchMedia('(max-width: 760px)').matches) focusGame();
      break;
    case 'log': for (const l of m.lines) print(l.level, l.text); break;
    case 'stats': Object.assign(game, { fps: m.fps, longest: m.longest, memory: m.memory, width: m.width, height: m.height }); break;
    case 'title': game.title = m.title; break;
    case 'paused': game.state = m.on ? 'paused' : 'running'; break;
    case 'exit':
      game.state = 'ended';
      print('note', m.code === 0 ? 'The program ended.' : `The program ended with exit code ${m.code}.`);
      break;
    case 'crash': {
      game.state = 'crashed';
      let places = [];
      try { places = m.frames.length ? await symbolize(m.frames.map((f) => f.offset)) : []; } catch { /* not compiled here */ }
      if (mine !== run) return;
      const frames = m.frames.map((f, i) => ({ ...(places[i] || {}), name: (places[i]?.function || f.name).replace(/^__original_main$/, 'main') })).filter((f) => f.path);
      // A recursion fills the trace with one function.
      const shown = frames.filter((f, i) => i < 3 || f.line !== frames[i - 1].line || f.name !== frames[i - 1].name).slice(0, 12);
      print('crash', m.message, { frames: shown });
      settings.bottomTab = 'console';
      settings.bottomOpen = true;
      const at = shown.find((f) => files.has(f.path));
      if (at) {
        setProblems([{ severity: 'error', message: `The game crashed here: ${m.message}`, path: at.path, line: at.line, column: at.column || 1, ranges: [], fixes: [], notes: [], flag: '', crash: true }, ...problems.value.filter((p) => !p.crash)]);
        reveal(at.path, at.line, at.column || 1);
      }
      break;
    }
    case 'file': if (m.size >= 0) print('note', `The game saved ${m.path}. It is kept for the next run.`); break;
    case 'picture': {
      const name = freeName(`${fileName()}.png`);
      download(m.blob, name.split('/').pop());
      toast('The screenshot was downloaded.', { action: { label: 'Add to project', run: async () => writeFile(freeName(`screenshots/${fileName()}.png`), new Uint8Array(await m.blob.arrayBuffer())) } });
      break;
    }
    case 'recording': game.recording = true; break;
    case 'video':
      game.recording = false;
      download(m.blob, `${fileName()}.${m.blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
      break;
    case 'key': for (const fn of keyHandlers) fn(m); break;
    default:
  }
});

const fileName = () => (config.value.title || project.name).toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'game';
export { fileName };
