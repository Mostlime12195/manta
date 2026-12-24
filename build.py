#!/usr/bin/env python3
"""Builds Manta into dist/.

    python3 build.py              everything
    python3 build.py engine       raylib and the engine layer (WebAssembly)
    python3 build.py toolchain    clang, the headers and the C++ library
    python3 build.py examples     Manta's and raylib's examples
    python3 build.py site         the editor and the player

Needs the Emscripten SDK (emcc on the PATH), Node 24 or later, and git.
"""

import concurrent.futures as futures
import gzip
import json
import os
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BUILD = ROOT / 'build'
DIST = ROOT / 'dist'
RAYLIB = ROOT / 'raylib' / 'src'
ENGINE = ROOT / 'engine'

RAYLIB_TAG = '6.2'
RAYLIB_REPO = 'https://github.com/raysan5/raylib.git'
RAYGUI_URL = 'https://raw.githubusercontent.com/raysan5/raygui/5.0/src/raygui.h'
CLANG_PACKAGE = '@yowasp/clang@22.0.0-git20695-13'

# Each module is compiled by itself, so that they build at the same time.
RAYLIB_MODULES = ['rcore', 'rshapes', 'rtextures', 'rtext', 'rmodels', 'raudio']
ENGINE_MODULES = ['manta', 'checks', 'shaders', 'libs']
CFLAGS = ['-O3', '-fPIC', '-msimd128', '-D_GNU_SOURCE', '-DPLATFORM_WEB', '-DGRAPHICS_API_OPENGL_ES3', '-DRLGL_MANTA',
          '-DSUPPORT_FILEFORMAT_JPG=1', '-DSUPPORT_FILEFORMAT_BMP=1', '-DSUPPORT_FILEFORMAT_TGA=1', '-DSUPPORT_FILEFORMAT_PSD=1',
          '-DSUPPORT_FILEFORMAT_HDR=1', '-DSUPPORT_FILEFORMAT_PIC=1', '-DSUPPORT_FILEFORMAT_PNM=1', '-DSUPPORT_FILEFORMAT_FLAC=1',
          '-DSUPPORT_FILEFORMAT_SVG=1',
          '-Wno-unused-result', '-Wno-tautological-compare', '-Wno-macro-redefined']


def run(args, **kw):
    r = subprocess.run([str(a) for a in args], capture_output=True, text=True, **kw)
    if r.returncode:
        sys.exit(f'{" ".join(str(a) for a in args)[:400]}\n{r.stdout}{r.stderr}')
    return r.stdout


def emscripten():
    """(emcc, sysroot, clang's own headers)"""
    emcc = shutil.which('emcc')
    if not emcc:
        sys.exit('emcc is not on the PATH. Install the Emscripten SDK and activate it.')
    home = Path(emcc).resolve().parent
    headers = sorted((home.parent / 'lib' / 'clang').iterdir())[-1] / 'include'
    return emcc, home / 'cache' / 'sysroot', headers


# ---------------------------------------------------------------------------
# The engine

def build_engine():
    out = BUILD / 'engine'
    out.mkdir(parents=True, exist_ok=True)
    emcc, _, _ = emscripten()
    flags = [*CFLAGS, f'-I{RAYLIB}', f'-I{RAYLIB}/external/glfw/include', f'-I{ENGINE}']

    # The headers any of the files may use: when one changes, build everything.
    headers = max(p.stat().st_mtime for p in [*RAYLIB.rglob('*.h'), *RAYLIB.rglob('platforms/*.c'), *ENGINE.glob('*.h'), Path(__file__)])

    def compile_one(src):
        obj = out / f'{src.stem}.o'
        if not obj.exists() or obj.stat().st_mtime < max(src.stat().st_mtime, headers):
            run([emcc, '-c', *flags, src, '-o', obj])
        return obj

    sources = [RAYLIB / f'{m}.c' for m in RAYLIB_MODULES] + [ENGINE / f'{m}.c' for m in ENGINE_MODULES]
    with futures.ThreadPoolExecutor(os.cpu_count()) as pool:
        objects = list(pool.map(compile_one, sources))

    # glsl.js is also a module for the tests; here it's a library function.
    glsl = (ENGINE / 'glsl.js').read_text().replace('export function translateGlsl', 'function translateGlsl')
    (out / 'library_glsl.js').write_text(
        'addToLibrary({\n  $translateGlsl__postset: ' + json.dumps(glsl.replace('function translateGlsl', 'translateGlsl = function')) + ',\n  $translateGlsl: null,\n});\n')

    run([emcc, *objects, '-o', out / 'engine.mjs', '-O3', '--no-entry',
         '--js-library', ENGINE / 'library_manta.js', '--js-library', out / 'library_glsl.js',
         '-sMAIN_MODULE=1', '-sNO_AUTOLOAD_DYLIBS', '-sERROR_ON_UNDEFINED_SYMBOLS=0', '-Wno-undefined', '-Wl,--allow-multiple-definition',
         '-sJSPI=1', '-sJSPI_EXPORTS=manta_run_main,manta_run_main_args',
         '-sUSE_GLFW=3', '-sMIN_WEBGL_VERSION=2', '-sMAX_WEBGL_VERSION=2', '-sGL_ENABLE_GET_PROC_ADDRESS=1',
         '-sALLOW_MEMORY_GROWTH=1', '-sMAXIMUM_MEMORY=4GB', '-sINITIAL_MEMORY=64MB', '-sSTACK_SIZE=8MB', '-sALLOW_TABLE_GROWTH=1',
         '-sFORCE_FILESYSTEM=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web', '-sEXIT_RUNTIME=0',
         '-sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,UTF8ToString,stringToUTF8,addFunction,GLFW,GL',
         '-sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE=$Manta,__cpp_exception,__c_longjmp'])

    # What a game can link to: the engine's own functions and the ones that
    # are written in JavaScript (gl*, glfw*, emscripten_*).
    wasm = (out / 'engine.wasm').read_bytes()
    names = wasm_exports(wasm)
    js = (out / 'engine.mjs').read_text()
    at = js.index('wasmImports={') if 'wasmImports={' in js else js.index('wasmImports = {')
    table = js[at:js.index('}', at)]
    names |= set(re.findall(r'[{,\s]"?([A-Za-z_]\w*)"?\s*:', table))
    (out / 'symbols.json').write_text(json.dumps(sorted(names)))
    print(f'engine: {len(wasm) / 1e6:.2f} MB, {len(gzip.compress(wasm)) / 1e6:.2f} MB gzipped, {len(names)} symbols')


def wasm_exports(wasm):
    def leb(i):
        value = shift = 0
        while True:
            b = wasm[i]
            i += 1
            value |= (b & 127) << shift
            shift += 7
            if b < 128:
                return value, i
    names = set()
    i = 8
    while i < len(wasm):
        section = wasm[i]
        size, i = leb(i + 1)
        end = i + size
        if section == 7:
            count, i = leb(i)
            for _ in range(count):
                n, i = leb(i)
                names.add(wasm[i:i + n].decode())
                i += n + 1
                _, i = leb(i)
        i = end
    return names


# ---------------------------------------------------------------------------
# The toolchain: clang, lld and what they read

def write_pack(path, files):
    """A pack: {path: bytes} as a JSON index and the files' bytes, gzipped (toolchain/pack.js reads it)."""
    names = sorted(files)
    index = json.dumps([[n, len(files[n])] for n in names]).encode()
    data = struct.pack('<I', len(index)) + index + b''.join(files[n] for n in names)
    path.write_bytes(gzip.compress(data, 9, mtime=0))
    print(f'{path.name}: {len(names)} files, {path.stat().st_size / 1e6:.2f} MB')


def read_tree(folder, prefix, skip=()):
    files = {}
    for p in folder.rglob('*'):
        rel = p.relative_to(folder).as_posix()
        if p.is_file() and not any(rel == s or rel.startswith(f'{s}/') for s in skip):
            files[f'{prefix}/{rel}'] = p.read_bytes()
    return files


def build_toolchain():
    out = BUILD / 'toolchain'
    out.mkdir(parents=True, exist_ok=True)
    emcc, sysroot, clang_headers = emscripten()

    # clang and lld
    package = BUILD / 'clang' / 'node_modules' / '@yowasp' / 'clang'
    if not package.exists():
        (BUILD / 'clang').mkdir(parents=True, exist_ok=True)
        run(['npm', 'install', '--no-save', '--ignore-scripts', '--prefix', BUILD / 'clang', CLANG_PACKAGE])
    run(['node', ROOT / 'toolchain' / 'llvm-patch.mjs', package / 'gen' / 'bundle.js', out / 'llvm.js'])

    def pack_wasm(n):
        target = out / f'{n}.gz'
        source = package / 'gen' / n
        if not target.exists():
            target.write_bytes(gzip.compress(source.read_bytes(), 9, mtime=0))
        return target.stat().st_size
    with futures.ThreadPoolExecutor(4) as pool:
        sizes = list(pool.map(pack_wasm, [f'llvm.core{n}.wasm' for n in ('', '2', '3', '4')]))
    print(f'clang: {sum(sizes) / 1e6:.1f} MB')

    # What C needs: clang's own headers, the C library's, raylib's.
    include = sysroot / 'include'
    c = {}
    for p in clang_headers.iterdir():
        if p.is_file() and re.match(r'(__std|std|float|limits|iso646|tgmath|inttypes|varargs|__float|__stdarg|__stddef|wasm_simd128)', p.name):
            c[f'usr/lib/clang/include/{p.name}'] = p.read_bytes()
    c |= read_tree(include, 'usr/include', skip=(
        'SDL', 'SDL3', 'X11', 'GL', 'EGL', 'AL', 'c++', 'compat', 'fakesdl', 'freetype2', 'harfbuzz', 'libmodplug', 'mimalloc', 'mimalloc.h',
        'mimalloc-new-delete.h', 'mimalloc-override.h', 'mimalloc-stats.h', 'sanitizer', 'profile', 'ogg', 'vorbis', 'crc32.h', 'deflate.h',
        'inflate.h', 'inffast.h', 'inffixed.h', 'inftrees.h', 'trees.h', 'zutil.h', 'gzguts.h', 'zlib.h', 'zconf.h', 'omp.h', 'ompx.h',
        'webgl', 'unwind_arm_ehabi.h', 'mach-o', 'scsi', 'netpacket'))
    c |= read_tree(include / 'compat', 'usr/compat', skip=('arm_neon.h',))
    for name in ('raylib.h', 'raymath.h', 'rlgl.h', 'rcamera.h', 'rgestures.h'):
        text = (RAYLIB / name).read_text()
        if name == 'rlgl.h':  # as raylib ships it, for a game that includes the implementation
            text = text.replace('defined(RLGL_MANTA)', '0')
        c[f'usr/include/{name}'] = text.encode()
    raygui = BUILD / 'raygui.h'
    if not raygui.exists():
        run(['curl', '-fsSL', RAYGUI_URL, '-o', raygui])
    c['usr/include/raygui.h'] = raygui.read_bytes()
    for p in (ROOT / 'toolchain' / 'include').rglob('*'):
        if p.is_file():
            c[f'usr/include/{p.relative_to(ROOT / "toolchain" / "include").as_posix()}'] = p.read_bytes()
    glfw = RAYLIB / 'external' / 'glfw' / 'include' / 'GLFW'
    c['usr/include/GLFW/glfw3.h'] = (glfw / 'glfw3.h').read_bytes()

    # The function that loops call (toolchain/loop-guard.js).
    guard = out / 'guard.o'
    run([emcc, '-c', '-O2', '-fPIC', ROOT / 'toolchain' / 'guard.c', '-o', guard])
    c['usr/lib/guard.o'] = guard.read_bytes()
    # setjmp() with WebAssembly's exceptions, which is how clang compiles it.
    setjmp = out / 'setjmp.o'
    run([emcc, '-c', '-O2', '-fPIC', '-fwasm-exceptions', '-sSUPPORT_LONGJMP=wasm', '-D__WASM_SJLJ__', '-fvisibility=hidden',
         f'-I{Path(emcc).resolve().parent}/system/lib/libc', Path(emcc).resolve().parent / 'system' / 'lib' / 'compiler-rt' / 'emscripten_setjmp.c', '-o', setjmp])
    c['usr/lib/setjmp.o'] = setjmp.read_bytes()
    write_pack(out / 'c.pack', c)

    # What C++ needs on top. The library is linked into the game, which keeps
    # the parts it uses.
    run([sys.executable, Path(emcc).resolve().parent / 'embuilder.py', '--pic', 'build', 'libc++-wasmexcept', 'libc++abi-wasmexcept', 'libunwind-wasmexcept'])
    cxx = read_tree(include / 'c++' / 'v1', 'usr/include/c++/v1', skip=('__cxx03',))
    libs = sysroot / 'lib' / 'wasm32-emscripten' / 'pic'
    for name in ('libc++-wasmexcept.a', 'libc++abi-wasmexcept.a', 'libunwind-wasmexcept.a'):
        cxx[f'usr/lib/{name.replace("-wasmexcept", "")}'] = (libs / name).read_bytes()
    exceptions = out / 'exceptions.o'
    run([emcc, '-c', '-O2', '-fPIC', ROOT / 'toolchain' / 'exceptions.c', '-o', exceptions])
    cxx['usr/lib/exceptions.o'] = exceptions.read_bytes()
    write_pack(out / 'cxx.pack', cxx)


# ---------------------------------------------------------------------------
# The player: the page that runs games, by itself or in the editor

def build_player():
    out = BUILD / 'player'
    out.mkdir(parents=True, exist_ok=True)
    for p in (ROOT / 'player').iterdir():
        shutil.copy2(p, out / p.name)
    shutil.copy2(ROOT / 'toolchain' / 'pack.js', out / 'pack.js')
    shutil.copy2(BUILD / 'engine' / 'engine.mjs', out / 'engine.mjs')
    wasm = (BUILD / 'engine' / 'engine.wasm').read_bytes()
    (out / 'engine.wasm.gz').write_bytes(gzip.compress(wasm, 9, mtime=0))


STEPS = {'engine': build_engine, 'toolchain': build_toolchain, 'player': build_player}

if __name__ == '__main__':
    for step in sys.argv[1:] or STEPS:
        STEPS[step]()
