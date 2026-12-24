# What Manta includes

| | License | Where |
| --- | --- | --- |
| [raylib](https://github.com/raysan5/raylib) 6.2, and the libraries in it | zlib, and others that are named in `raylib/src/external` | `raylib/`, with changes marked `MANTA:` |
| raylib's examples | zlib. The files that they load have licenses of their own, in the `LICENSE.md` next to them | downloaded by `build.py` |
| [raygui](https://github.com/raysan5/raygui) 5.0 | zlib | downloaded by `build.py` |
| [YoWASP's clang](https://github.com/YoWASP/clang) | ISC | npm, changed by `toolchain/llvm-patch.mjs` |
| [LLVM, clang, lld, libc++](https://llvm.org) | Apache 2.0 with LLVM exceptions | in YoWASP's clang, and in Emscripten |
| [Emscripten](https://emscripten.org) and musl | MIT | the engine, and the headers |
| The sprite, sound and music editors | MIT, Copyright (c) 2026 Hack Club | `editor/assets/`, changed |
| [CodeMirror](https://codemirror.net), [Vue](https://vuejs.org), [fflate](https://github.com/101arrowz/fflate) | MIT | npm |
| [clang-format for WebAssembly](https://github.com/wasm-fmt/clang-format) | MIT, and LLVM's | npm |
| [Lucide](https://lucide.dev) | ISC | npm |
| [Inter](https://rsms.me/inter/), [JetBrains Mono](https://www.jetbrains.com/lp/mono/) | SIL Open Font License 1.1 | npm |
