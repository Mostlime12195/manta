# Manta

Write raylib games in C or C++ and run them in the browser: **https://mostlime12195.github.io/manta/**

The compiler (clang) and raylib 6.2 both run on your own computer, as WebAssembly. No server compiles or streams anything, and your projects stay in the browser's storage.

![The editor with the platformer starter](docs/editor.png)

## What works

- **Normal raylib code.** `while (!WindowShouldClose())` runs unchanged, and so do blocking calls such as `WaitTime()`. You don't need `emscripten_set_main_loop()`.
- **C and C++**, up to C23 and C++23, with the C++ standard library, exceptions, several files, and headers. `raymath.h`, `rlgl.h` and `raygui.h` are included.
- **Desktop shaders.** GLSL 330, 120 and 100 are translated to what WebGL 2 takes.
- **Crashes with a place.** A null pointer, an index outside an array, a failed `assert()` or an uncaught exception shows the file, the line and the calls that led there. An endless loop doesn't freeze the page.
- **raylib's own examples.** 222 of them are in the editor. The one with compute shaders is missing, because WebGL has none.
- **Saved files.** What a game writes with `SaveFileText()` and the like is there the next time that it runs.

The editor has completion from the compiler, checks while you type, the raylib reference, search, renaming, clang-format, editors for sprites, sounds and music, screenshots, video recording, and a layout for phones.

You can export a game as a web page for itch.io, as one HTML file, or as a CMake project for Windows, macOS and Linux. A link can hold a whole project.

## Browsers

Games need [JSPI](https://caniuse.com/wasm-jspi): Chrome or Edge 137, Firefox 153, or Safari 27, or later versions. Manta is tested in Chrome and Firefox, but not in Safari.

## What doesn't work

- Compute shaders and other things that OpenGL ES 3.0 doesn't have
- Threads and sockets
- Libraries other than raylib, raymath, rlgl and raygui, unless their source is in the project

## Building it

You need the [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html) 6.0.13, Node 24 and Python 3.

    npm ci
    python3 build.py        # everything, into dist/
    npm test                # needs Playwright's Chromium: npx playwright install chromium

To work on the editor, run `python3 build.py` once and then `npm run dev`. `python3 build.py --help` lists the steps.

| Folder | |
| --- | --- |
| `raylib/` | raylib's source. The changes are marked with `MANTA:` |
| `engine/` | What raylib runs on: waiting for frames, checks, shader translation |
| `toolchain/` | clang and lld in a web worker |
| `player/` | The page that runs a game, in the editor and in exports |
| `editor/` | The editor (Vue and CodeMirror) |
| `tests/` | Tests in a real browser |

## Licenses

Manta is under the [MIT license](LICENSE). [THIRD_PARTY.md](THIRD_PARTY.md) lists what it includes. It isn't an official raylib project.
