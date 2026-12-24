// The engine's JavaScript side. player.js drives it through Module.manta.

addToLibrary({
  $Manta__deps: ['$loadWebAssemblyModule', '$addFunction', '$FS', '$lengthBytesUTF8', '$stringToUTF8', '$UTF8ToString', '$callUserCallback', '$TTY', '__cpp_exception'],
  $Manta__postset: 'Module["manta"] = Manta;',
  $Manta: {
    paused: false,
    steps: 0, // frames to run while paused
    pausedAt: 0,
    pausedMs: 0,
    stopped: false,
    lastFrame: 0, // the last frame's requestAnimationFrame time
    due: 0, // when the next frame may start, with a target FPS
    frames: 0,
    onpresent: null, // () => {}: called right after the game has drawn a frame
    onframe: null, // (time) => {}: called for each frame, before the game continues

    setPaused(on) {
      if (on === Manta.paused) return;
      Manta.paused = on;
      if (on) Manta.pausedAt = performance.now();
      else {
        Manta.pausedMs += performance.now() - Manta.pausedAt;
        Manta.lastFrame = 0;
      }
    },

    /** Runs one frame while paused. */
    step() { if (Manta.paused) Manta.steps++; },

    /** Loads a game (a WebAssembly.Module made by toolchain/compiler.js) and returns a function that runs its main(). */
    async load(module) {
      const exports = Manta.game = await loadWebAssemblyModule(module, { loadAsync: true, global: true, nodelete: true, allowUndefined: true }, 'game', {});
      const main = exports['__main_argc_argv'] || exports['main'];
      if (!main) throw new Error('The game has no main() function.');
      // clang gives an `int main(void)` the two parameters as well, sometimes.
      const withArgs = main.length === 2;
      return (args = ['game']) => {
        if (!withArgs) return Module['_manta_run_main'](addFunction(main, 'i'));
        const argv = _malloc((args.length + 1) * 4);
        args.forEach((arg, i) => {
          const size = lengthBytesUTF8(arg) + 1;
          const p = _malloc(size);
          stringToUTF8(arg, p, size);
          HEAPU32[(argv >> 2) + i] = p;
        });
        HEAPU32[(argv >> 2) + args.length] = 0;
        return Module['_manta_run_main_args'](addFunction(main, 'iii'), args.length, argv);
      };
    },

    uniforms: [], // values to set in the next program (manta_set_uniforms)
    game: null, // what the game's module exports

    /** What an uncaught C++ exception says: "std::runtime_error: no more enemies". */
    exceptionText(e) {
      try { return UTF8ToString(Manta.game['manta_exception_text'](e.getArg(Manta.game['__cpp_exception'] || ___cpp_exception, 0))); } catch { return ''; }
    },
    thrownAt: '', // the stack trace of the last throw

    /** Prints what's left of a line without an end. */
    finishLines() {
      for (const fd of [1, 2]) {
        const tty = FS.getStream(fd)?.tty;
        if (tty?.output?.length) TTY.stream_ops.fsync({ tty });
      }
    },
  },

  // These use Manta without saying so (__deps): it comes with the loader, whose
  // own dependencies can't be linked for a function that C code calls. build.py
  // always includes it.
  manta_wait_frame__async: true,
  manta_wait_frame__sig: 'dd',
  manta_wait_frame: (targetMs) => new Promise((resolve) => {
    if (Manta.stopped) return;
    Manta.onpresent?.();
    const tick = (time) => {
      if (Manta.stopped) return;
      if (Manta.paused && !Manta.steps) { requestAnimationFrame(tick); return; }
      let frameMs;
      if (Manta.paused) {
        Manta.steps--;
        frameMs = targetMs || 1000 / 60;
      } else {
        if (targetMs > 0) {
          // The frame that's nearest to when the next one is due. Being early
          // by up to a quarter of a frame is fine: displays aren't exactly
          // 60 Hz.
          if (time < Manta.due - targetMs / 4) { requestAnimationFrame(tick); return; }
          Manta.due = Math.max(Manta.due + targetMs, time);
        }
        // In a background tab no frames run: don't report hours for one.
        frameMs = Manta.lastFrame ? Math.min(time - Manta.lastFrame, 250) : targetMs || 1000 / 60;
      }
      Manta.lastFrame = time;
      Manta.frames++;
      Manta.onframe?.(time);
      resolve(frameMs);
    };
    requestAnimationFrame(tick);
  }),

  manta_wait_ms__async: true,
  manta_wait_ms__sig: 'vd',
  manta_wait_ms: (ms) => new Promise((resolve) => {
    const done = () => {
      if (Manta.stopped) return;
      if (Manta.paused) setTimeout(done, 50);
      else resolve();
    };
    setTimeout(done, ms);
  }),

  manta_wait_turn__async: true,
  manta_wait_turn__sig: 'v',
  manta_wait_turn: () => new Promise((resolve) => {
    const done = () => {
      if (Manta.stopped) return;
      if (Manta.paused) setTimeout(done, 50);
      else resolve();
    };
    // Timers in a row wait at least 4 ms; a message doesn't.
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); done(); };
    port2.postMessage(0);
  }),

  manta_paused_ms__sig: 'd',
  manta_paused_ms: () => Manta.pausedMs + (Manta.paused ? performance.now() - Manta.pausedAt : 0),

  // What a C++ throw and a longjmp() carry. The engine itself has neither, so
  // Emscripten leaves them out.
  __cpp_exception: 'new WebAssembly.Tag({ parameters: ["i32"] })',
  __c_longjmp: 'new WebAssembly.Tag({ parameters: ["i32"] })',

  manta_note_throw__sig: 'v',
  manta_note_throw: () => { Manta.thrownAt = new Error().stack; },

  manta_stop__sig: 'vi',
  manta_stop: (code) => {
    const e = new Error('A runtime check failed.');
    e.name = 'MantaStop';
    e.code = code;
    throw e;
  },

  manta_translate_shader__deps: ['$UTF8ToString', '$lengthBytesUTF8', '$stringToUTF8', '$translateGlsl'],
  manta_translate_shader__sig: 'ppii',
  manta_translate_shader: (code, isFragment, attempt) => {
    const text = translateGlsl(UTF8ToString(code), !!isFragment, attempt);
    if (text === null) return 0;
    if (!attempt) Manta.uniforms.push(...translateGlsl.uniformValues(UTF8ToString(code)));
    const size = lengthBytesUTF8(text) + 1;
    const p = _malloc(size);
    stringToUTF8(text, p, size);
    return p;
  },

  // Values that uniforms have from the start (uniform float x = 1.0;), which
  // WebGL's language doesn't have. Called when a program was linked.
  manta_set_uniforms__sig: 'vi',
  manta_set_uniforms: (program) => {
    const list = Manta.uniforms.splice(0);
    if (!list.length) return;
    const before = GLctx.getParameter(0x8B8D /* CURRENT_PROGRAM */);
    GLctx.useProgram(GL.programs[program]);
    for (const { name, type, values } of list) {
      const at = GLctx.getUniformLocation(GL.programs[program], name);
      if (!at) continue;
      if (type.startsWith('mat')) GLctx[`uniformMatrix${type[3]}fv`](at, false, values);
      else if (type === 'uint') GLctx.uniform1uiv(at, values);
      else GLctx[`uniform${/\d$/.exec(type)?.[0] || 1}${/^(int|bool|ivec)/.test(type) ? 'iv' : 'fv'}`](at, values);
    }
    GLctx.useProgram(before);
  },

  manta_polygon_mode__sig: 'ii',
  manta_polygon_mode: (mode) => {
    const ext = GLctx.mantaPolygonMode ??= GLctx.getExtension('WEBGL_polygon_mode') || { missing: true };
    if (ext.missing) return 0;
    ext.polygonModeWEBGL(0x0408 /* FRONT_AND_BACK */, mode);
    return 1;
  },
});
