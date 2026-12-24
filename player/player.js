// Runs a game: a WebAssembly module made by the compiler, with the engine
// (engine.mjs) and the project's files.
//
// In the editor, this page is in a sandboxed frame: a game that someone shared
// can't get at the editor's projects. The editor sends the game ("run") and
// gets messages back: log, state, stats, crash, exit, save.
// By itself (an exported game), it loads the pack named in
// <meta name="manta-game">.

import { fetchGzip, readPack } from './pack.js';
import { openSaves } from './saves.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const stage = $('stage');
const GAME_DIR = '/game';

const embedded = parent !== window && !document.querySelector('meta[name="manta-game"]');
const send = (type, data = {}) => { if (embedded) parent.postMessage({ manta: true, type, ...data }, '*'); };

let engine = null; // the engine's Module
let scaling = 'fit'; // fit | pixel | actual
let finished = false;

// ---------------------------------------------------------------------------
// Messages over the game

function showMessage(title, { text = '', over = false, progress = null, button = '', onClick = null } = {}) {
  $('message').hidden = false;
  $('message').classList.toggle('over', over);
  $('message-title').textContent = title;
  $('message-text').textContent = text;
  $('progress').hidden = progress === null;
  if (progress !== null) $('progress').value = progress;
  $('message-button').hidden = !button;
  $('message-button').textContent = button;
  $('message-button').onclick = onClick;
}
const hideMessage = () => { $('message').hidden = true; };

// ---------------------------------------------------------------------------
// The canvas's size on the page

function fitCanvas() {
  const { width, height } = canvas;
  const room = { width: stage.clientWidth, height: stage.clientHeight };
  if (!width || !height || !room.width) return;
  let scale = Math.min(room.width / width, room.height / height);
  if (scaling === 'actual') scale = 1;
  // Whole multiples of the screen's own pixels keep pixel art even.
  else if (scaling === 'pixel') {
    const dpr = devicePixelRatio;
    const whole = Math.floor(scale * dpr);
    if (whole >= 1) scale = whole / dpr;
  }
  canvas.style.setProperty('--w', `${width * scale}px`);
  canvas.style.setProperty('--h', `${height * scale}px`);
  stage.classList.toggle('pixelated', scaling === 'pixel');
}
new ResizeObserver(fitCanvas).observe(stage);
new MutationObserver(fitCanvas).observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
document.addEventListener('fullscreenchange', fitCanvas);

function goFullscreen() {
  // Needs a recent click or key press; without one, the next one does it.
  const go = () => stage.requestFullscreen({ navigationUI: 'hide' });
  go().catch(() => {
    const later = () => {
      removeEventListener('pointerup', later, true);
      removeEventListener('keyup', later, true);
      go().catch(() => {});
    };
    addEventListener('pointerup', later, true);
    addEventListener('keyup', later, true);
  });
}

// ---------------------------------------------------------------------------
// Input

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', () => canvas.focus());
// In the editor, the editor gives the frame the focus: a browser may not let the frame take it.
const focusCanvas = () => { if (!embedded || document.hasFocus()) canvas.focus(); };
addEventListener('focus', focusCanvas);
addEventListener('paste', (e) => { window._lastClipboardString = e.clipboardData?.getData('text/plain') || ''; });

// Keys that would scroll or leave the page. Others (reload, the developer
// tools) stay the browser's.
const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'PageUp', 'PageDown', 'Home', 'End', 'Backspace', 'Slash', 'Quote', 'AltLeft', 'AltRight', 'F1', 'F2', 'F3', 'F4', 'F6', 'F7', 'F8', 'F9', 'F10']);
addEventListener('keydown', (e) => {
  if (embedded && isEditorKey(e)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    send('key', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey });
    return;
  }
  if (GAME_KEYS.has(e.code) && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'BUTTON') e.preventDefault();
}, true);
let paused = false;
// Run and stop, pause, next frame, and a few with Ctrl or Cmd. The game gets all others.
const isEditorKey = (e) => e.code === 'F5' || e.code === 'F6' || (e.code === 'F10' && paused) || ((e.ctrlKey || e.metaKey) && /^(Enter|KeyS|KeyP|KeyK)$/.test(e.code));

// ---------------------------------------------------------------------------
// Output

function levelOf(text, isError) {
  if (/^(WARNING|ERROR|FATAL): /.test(text)) return text[0] === 'W' ? 'warning' : 'error';
  if (/^(INFO|DEBUG|TRACE): /.test(text)) return 'engine';
  return isError ? 'error' : 'log';
}

let queue = [];
let flushing = 0;
function log(level, text) {
  if (!embedded) {
    console[level === 'error' ? 'error' : level === 'warning' ? 'warn' : 'log'](text);
    return;
  }
  // A game can print thousands of lines in a frame: send them together.
  if (queue.length < 5000) queue.push({ level, text });
  else if (queue.length === 5000) queue.push({ level: 'warning', text: '(More was printed than the console can show.)' });
  flushing ||= setTimeout(flushLog, 30);
}
function flushLog() {
  clearTimeout(flushing);
  flushing = 0;
  if (queue.length) send('log', { lines: queue });
  queue = [];
}

// ---------------------------------------------------------------------------
// Starting

/**
 * game: {wasm: bytes, files: Map of path to bytes, title, args, and either
 * saves: Map of path to bytes (or null), or saveKey, to keep them here}
 */
async function run(game) {
  if (!('Suspending' in WebAssembly)) {
    showMessage("This browser can't run the game yet.", { text: 'It needs WebAssembly stack switching (JSPI): Chrome or Edge 137, Firefox 153, or Safari 27, or a later version of one of them.' });
    send('state', { state: 'unsupported' });
    return;
  }
  const [{ default: createEngine }, saves, wasm, gameModule] = await Promise.all([
    import('./engine.mjs'),
    embedded ? { all: async () => game.saves || new Map(), set: (path, data) => send('save', { path, data }) } : openSaves(game.saveKey),
    compileEngine(),
    WebAssembly.compile(game.wasm),
  ]);
  engine = await createEngine({
    canvas,
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm), fail);
      return {};
    },
    print: (text) => log(levelOf(text, false), text),
    printErr: (text) => /^Aborted\(/.test(text) || log(levelOf(text, true), text),
    // The canvas starts when the game opens a window.
    noInitialRun: true,
    mantaFullscreen: goFullscreen,
    mantaRefreshRate: 60,
    setStatus: () => {},
  });

  const { FS, manta } = engine;
  FS.mkdirTree(GAME_DIR);
  const write = (path, data) => {
    const full = `${GAME_DIR}/${path}`;
    FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    FS.writeFile(full, data);
  };
  for (const [path, data] of game.files) write(path, data);
  for (const [path, data] of await saves.all()) {
    if (data === null) { try { FS.unlink(`${GAME_DIR}/${path}`); } catch { /* it's not there */ } } else write(path, data);
  }
  FS.chdir(GAME_DIR);
  watchFiles(FS, saves);

  // The window's title is the game's, and the page's when it's by itself.
  const setTitle = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
  Object.defineProperty(document, 'title', {
    configurable: true,
    get: () => setTitle.get.call(document),
    set: (title) => { if (title.trim()) { setTitle.set.call(document, title); send('title', { title }); } },
  });

  const start = await manta.load(gameModule);
  let seen = 0;
  manta.onframe = (time) => {
    if (!seen++) {
      canvas.classList.add('on');
      hideMessage();
    }
    frameStats(time);
  };
  measureRefreshRate();
  focusCanvas();
  send('state', { state: 'running' });
  try {
    const code = await start(['game', ...(game.args || [])]);
    ended(code);
  } catch (e) {
    fail(e);
  }
}

let engineModule = null;
function compileEngine(onProgress) {
  engineModule ||= fetchGzip(document.querySelector('meta[name="manta-engine"]')?.content || 'engine.wasm.gz', { onProgress, headers: { 'Content-Type': 'application/wasm' } }).then((r) => WebAssembly.compileStreaming(r));
  return engineModule;
}

function ended(code) {
  if (finished) return;
  finished = true;
  try { engine._manta_flush(); engine.manta.finishLines(); } catch { /* it already stopped */ }
  engine.manta.stopped = true;
  flushLog();
  stopSound();
  if (document.pointerLockElement) document.exitPointerLock();
  send('exit', { code });
  if (!embedded) {
    if (document.fullscreenElement) document.exitFullscreen();
    showMessage('The game has ended.', { over: true, button: 'Play again', onClick: () => location.reload() });
  } else {
    showMessage(code === 0 ? 'The program ended.' : `The program ended with exit code ${code}.`, { over: canvas.classList.contains('on') });
  }
}

const REASONS = [
  [/memory access out of bounds|index out of bounds|out-of-bounds/i, 'The game used memory outside of its own (a bad pointer or index).'],
  [/null function|signature mismatch|table index is out of bounds|indirect call/i, 'The game called a function pointer that is not set, or that points to another kind of function.'],
  [/divide by zero/i, 'The game divided a whole number by zero.'],
  [/call stack|too much recursion/i, 'The game ran out of stack: a function keeps calling itself, or a local array is very large.'],
  [/Aborted\(Assertion failed: (.*), at: (.*?),(\d+),(\w*)/s, (m) => `An assert() failed: ${m[1]} (${m[2]}, line ${m[3]})`],
  [/abort/i, 'The game called abort(), or an assert() failed.'],
  [/unreachable/i, 'The game reached code that should never run.'],
  [/SuspendError|trying to suspend/i, 'The game waited (for a frame, or in a sleep) in a function that the browser calls, such as an audio callback. Only main() and what it calls can wait.'],
];

function fail(e) {
  if (finished) return;
  if (e?.name === 'ExitStatus') { ended(e.status); return; }
  finished = true;
  if (engine?.manta) engine.manta.stopped = true;
  try { engine._manta_flush(); engine.manta.finishLines(); } catch { /* the stack may be broken */ }
  flushLog();
  stopSound();
  if (document.pointerLockElement) document.exitPointerLock();
  const text = String(e?.message || e);
  let message = text;
  const stopped = e?.name === 'MantaStop';
  const cpp = !stopped && WebAssembly.Exception && e instanceof WebAssembly.Exception;
  let stack = e?.stack;
  if (cpp) {
    const what = engine.manta.exceptionText(e);
    message = `Nothing caught a C++ exception${what ? ` (${what})` : ''}.`;
    stack = engine.manta.thrownAt;
  }
  else if (!stopped) {
    for (const [re, reason] of REASONS) {
      const m = re.exec(text);
      if (m) { message = typeof reason === 'string' ? reason : reason(m); break; }
    }
  }
  send('crash', { message, raw: text, stopped, frames: framesOf(stack) });
  if (!embedded) console.error(e);
  showMessage('The game crashed.', { over: true, text: embedded ? 'The console says where.' : message, ...(embedded ? {} : { button: 'Restart', onClick: () => location.reload() }) });
}

/** The game's functions in a stack trace: [{name, offset}]. */
function framesOf(stack = '') {
  const frames = [];
  for (const line of stack.split('\n')) {
    const m = /wasm-function\[(\d+)\]:0x([0-9a-f]+)/.exec(line);
    if (!m) continue;
    // Chrome: "at name (wasm://…)", Firefox and Safari: "name@…". Only the
    // game's functions have names; the engine is built without them.
    const name = /^at (.+?) \(/.exec(line.trim())?.[1] || /^([^@]+)@/.exec(line.trim())?.[1] || '';
    if (!name || /^(wasm-function|\d+$)/.test(name)) continue;
    frames.push({ name: name.replace(/^game\.wasm\./, ''), offset: parseInt(m[2], 16) });
  }
  return frames.slice(0, 30);
}

addEventListener('error', (e) => { if (engine && e.error) fail(e.error); });
addEventListener('unhandledrejection', (e) => {
  // The browser said no to something, such as locking the pointer before a click. The game goes on.
  if (engine && e.reason && !(e.reason instanceof DOMException)) fail(e.reason);
});

// ---------------------------------------------------------------------------
// Files that the game writes: kept for the next run

function watchFiles(FS, saves) {
  const changed = new Set();
  let timer = 0;
  const store = () => {
    timer = 0;
    for (const full of changed) {
      const path = full.slice(GAME_DIR.length + 1);
      let data = null;
      try { data = FS.readFile(full).slice(); } catch { /* deleted */ }
      saves.set(path, data);
      if (!embedded && data && /screenshot\d+\.png$/.test(path)) download(new Blob([data], { type: 'image/png' }), path);
    }
    changed.clear();
  };
  const note = (path) => {
    if (!path.startsWith(`${GAME_DIR}/`)) return;
    changed.add(path);
    timer ||= setTimeout(store, 200);
  };
  const close = FS.close;
  FS.close = (stream) => {
    const wrote = stream.node && (stream.flags & 3) !== 0 && FS.isFile(stream.node.mode);
    const path = wrote ? FS.getPath(stream.node) : '';
    close(stream);
    if (wrote) note(path);
  };
  const unlink = FS.unlink;
  FS.unlink = (path) => { const full = path.startsWith('/') ? path : `${FS.cwd()}/${path}`; unlink(path); note(full); };
  const rename = FS.rename;
  FS.rename = (from, to) => {
    const full = (p) => (p.startsWith('/') ? p : `${FS.cwd()}/${p}`);
    rename(from, to);
    note(full(from));
    note(full(to));
  };
  addEventListener('pagehide', store);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------------------------------------------------------------------------
// Frames per second

let statsStart = 0;
let statsFrames = 0;
let longest = 0;
let before = 0;
function frameStats(time) {
  if (before) longest = Math.max(longest, time - before);
  before = time;
  statsFrames++;
  if (!statsStart) { statsStart = time; statsFrames = 0; return; }
  if (time - statsStart < 500) return;
  send('stats', { fps: (statsFrames * 1000) / (time - statsStart), longest, memory: engine.HEAPU8.length, width: canvas.width, height: canvas.height });
  statsStart = time;
  statsFrames = 0;
  longest = 0;
}

/** GetMonitorRefreshRate(): browsers don't say, so time some frames. */
function measureRefreshRate() {
  const times = [];
  const tick = (t) => {
    times.push(t);
    if (times.length < 30) { requestAnimationFrame(tick); return; }
    const gaps = times.slice(1).map((x, i) => x - times[i]).sort((a, b) => a - b);
    const rate = 1000 / gaps[gaps.length >> 1];
    const common = [60, 75, 90, 120, 144, 165, 240];
    engine.mantaRefreshRate = common.find((r) => Math.abs(r - rate) < r * 0.04) || Math.round(rate);
  };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// Sound, pictures and video

const devices = () => (window.miniaudio?.devices || []).filter((d) => d?.webaudio);

function stopSound() { for (const d of devices()) d.webaudio.close().catch(() => {}); }

let muted = false;
const outputs = new Map(); // scriptNode -> its GainNode
function routeSound() {
  for (const { webaudio, scriptNode } of devices()) {
    if (!scriptNode || outputs.has(scriptNode)) continue;
    const gain = webaudio.createGain();
    scriptNode.disconnect();
    scriptNode.connect(gain);
    gain.connect(webaudio.destination);
    outputs.set(scriptNode, gain);
  }
  for (const gain of outputs.values()) gain.gain.value = muted ? 0 : 1;
}
function setMuted(on) {
  muted = on;
  if (muted || outputs.size) routeSound();
}
setInterval(() => { if (muted) routeSound(); }, 500); // a game can open its sound later

/** A picture of the next frame. WebGL clears the canvas once a frame is shown, so it's taken right after the game draws. */
function takePicture() {
  engine.manta.onpresent = () => {
    engine.manta.onpresent = null;
    canvas.toBlob((blob) => { if (blob) send('picture', { blob }); });
  };
}

let recorder = null;
function record(on) {
  if (!on) { recorder?.stop(); return; }
  if (recorder) return;
  const stream = canvas.captureStream();
  routeSound();
  for (const [node, gain] of outputs) {
    const to = node.context.createMediaStreamDestination();
    gain.connect(to);
    for (const track of to.stream.getAudioTracks()) stream.addTrack(track);
    break;
  }
  const type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const parts = [];
  recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12e6 });
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = () => {
    recorder = null;
    send('video', { blob: new Blob(parts, { type: type.split(';')[0] }) });
  };
  recorder.start(1000);
  send('recording', {});
}

// ---------------------------------------------------------------------------

addEventListener('message', (e) => {
  if (!embedded || e.source !== parent) return;
  const m = e.data;
  switch (m.type) {
    case 'run':
      scaling = m.scaling || 'fit';
      muted = !!m.muted;
      run(m.game).catch(fail);
      break;
    case 'pause': paused = m.on; engine?.manta?.setPaused(m.on); for (const d of devices()) { if (m.on) d.webaudio.suspend(); else d.webaudio.resume(); } send('paused', { on: m.on }); break;
    case 'step': engine?.manta?.step(); break;
    case 'scaling': scaling = m.scaling; fitCanvas(); break;
    case 'mute': setMuted(m.on); break;
    case 'picture': if (engine?.manta) takePicture(); break;
    case 'record': record(m.on); break;
    case 'fullscreen': goFullscreen(); break;
    case 'focus': focusCanvas(); break;
    default:
  }
});

async function runPack(url) {
  let total = 0;
  let got = 0;
  const onProgress = (n) => { got += n; if (total) $('progress').value = got / total; };
  showMessage('Loading…', { progress: 0 });
  const sizes = document.querySelector('meta[name="manta-size"]')?.content;
  total = +sizes || 0;
  const [pack] = await Promise.all([
    fetchGzip(url, { onProgress }).then((r) => r.arrayBuffer()).then(readPack),
    compileEngine(onProgress),
  ]);
  const info = JSON.parse(new TextDecoder().decode(pack.get('manta/game.json')));
  const wasm = pack.get('manta/game.wasm');
  const files = new Map([...pack].filter(([p]) => p.startsWith('files/')).map(([p, d]) => [p.slice(6), d]));
  scaling = info.scaling || 'fit';
  document.title = info.title;
  await run({ wasm, files, title: info.title, saveKey: info.saveKey });
}

const pack = document.querySelector('meta[name="manta-game"]')?.content;
if (pack) runPack(pack).catch((e) => { console.error(e); showMessage("The game couldn't load.", { text: e.message, button: 'Try again', onClick: () => location.reload() }); });
else if (embedded) {
  // Get ahead: the engine is ready by the time the game arrives.
  import('./engine.mjs');
  compileEngine().catch(() => {});
  send('ready');
}
else showMessage('There is no game here.', { text: 'This page runs games for the Manta editor.' });
