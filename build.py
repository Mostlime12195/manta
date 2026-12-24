#!/usr/bin/env python3
"""Builds Manta into dist/.

    python3 build.py              everything
    python3 build.py engine       raylib and the engine layer (WebAssembly)
    python3 build.py toolchain    clang, the headers and the C++ library
    python3 build.py player       the page that runs games
    python3 build.py examples     raylib's own examples
    python3 build.py docs         the documentation in raylib's headers
    python3 build.py prebuilt     the starters and examples, compiled
    python3 build.py site         the editor, with all of that, in dist/

    python3 build.py public       all but the editor, for `npm run dev`

Needs the Emscripten SDK (emcc on the PATH), Node 24 or later, and git.
"""

import concurrent.futures as futures
import gzip
import hashlib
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
    glsl = (ENGINE / 'glsl.js').read_text().replace('export function', 'function')
    glsl = f'translateGlsl = (() => {{\n{glsl}\ntranslateGlsl.uniformValues = uniformValues;\nreturn translateGlsl;\n}})();'
    (out / 'library_glsl.js').write_text(
        'addToLibrary({\n  $translateGlsl__postset: ' + json.dumps(glsl) + ',\n  $translateGlsl: null,\n});\n')

    run([emcc, *objects, '-o', out / 'engine.mjs', '-O3', '--no-entry',
         '--js-library', ENGINE / 'library_manta.js', '--js-library', out / 'library_glsl.js',
         '-sMAIN_MODULE=1', '-sNO_AUTOLOAD_DYLIBS', '-sERROR_ON_UNDEFINED_SYMBOLS=0', '-Wno-undefined', '-Wl,--allow-multiple-definition',
         '-sJSPI=1', '-sJSPI_EXPORTS=manta_run_main,manta_run_main_args',
         '-sUSE_GLFW=3', '-sMIN_WEBGL_VERSION=2', '-sMAX_WEBGL_VERSION=2', '-sGL_ENABLE_GET_PROC_ADDRESS=1',
         '-sALLOW_MEMORY_GROWTH=1', '-sMAXIMUM_MEMORY=4GB', '-sINITIAL_MEMORY=64MB', '-sSTACK_SIZE=8MB', '-sALLOW_TABLE_GROWTH=1',
         '-sFORCE_FILESYSTEM=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web', '-sEXIT_RUNTIME=0',
         '-sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,UTF8ToString,stringToUTF8,addFunction,GLFW,GL',
         '-sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE=$Manta,__cpp_exception,__c_longjmp'])

    keep_main_plain(out / 'engine.mjs')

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


def keep_main_plain(js):
    """Emscripten makes every export called main return a promise, in the game's
    module too. manta_run_main() calls that one from C, so it has to stay as it
    is: with the promise, Firefox takes the game for finished at its first wait."""
    text = js.read_text()
    fixed = text.replace('manta_run_main_args|main|__main_argc_argv)$/', 'manta_run_main_args)$/')
    if fixed == text:
        sys.exit(f'{js.name} is not as expected: keep_main_plain() in build.py has to change.')
    js.write_text(fixed)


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


# ---------------------------------------------------------------------------
# raylib's own examples, and the documentation in its headers

SITE = BUILD / 'site'

# These need a desktop's OpenGL headers, or compute shaders.
NO_EXAMPLE = {'gl_scissor_shapes', 'raylib_opengl_interop', 'rlgl_standalone', 'embedded_files_loading', 'shaders_rlgl_compute'}
GROUPS = ['core', 'shapes', 'textures', 'text', 'models', 'shaders', 'audio', 'others']


def raylib_source():
    src = BUILD / 'raylib'
    if not src.exists():
        run(['git', 'clone', '--quiet', '--depth', '1', '--branch', RAYLIB_TAG, '--filter=blob:none', '--sparse', RAYLIB_REPO, src])
        run(['git', '-C', src, 'sparse-checkout', 'set', 'examples', 'src', 'tools/rlparser/output'])
    return src


def example_files(folder, source):
    """What an example needs: the headers it includes and the resources it names."""
    found = {source.name}
    todo = [source]
    while todo:
        path = todo.pop()
        text = path.read_text('utf-8', 'replace')
        names = []
        if path.suffix in ('.c', '.h'):
            for name in re.findall(r'#\s*include\s+"([^"]+)"', text):
                names.append(name)
            for name in re.findall(r'"((?:\./)?resources/[^"\n]*)"', text):
                names.append(re.sub(r'%[0-9.]*[a-z]', '*', name.removeprefix('./')))
        elif path.suffix == '.obj':
            names = [f'{path.parent.relative_to(folder)}/{n.strip()}' for n in re.findall(r'^mtllib\s+(.+)$', text, re.M)]
        elif path.suffix == '.mtl':
            names = [f'{path.parent.relative_to(folder)}/{n.strip().split()[-1]}' for n in re.findall(r'^\s*(?:map_\w+|bump|norm)\s+(.+)$', text, re.M)]
        elif path.suffix == '.gltf':
            names = [f'{path.parent.relative_to(folder)}/{n}' for n in re.findall(r'"uri"\s*:\s*"([^":]+)"', text)]
        elif path.suffix == '.fnt':
            names = [f'{path.parent.relative_to(folder)}/{n}' for n in re.findall(r'file="([^"]+)"', text)]
        for name in names:
            matches = [folder / name] if '*' not in name else folder.glob(name)
            for m in matches:
                rel = os.path.relpath(m, folder)
                if m.is_file() and not rel.startswith('..') and rel not in found:
                    found.add(rel)
                    todo.append(m)
    # Who made the resources, and under which license.
    for rel in list(found):
        for parent in (folder / rel).parents:
            note = parent / 'LICENSE.md'
            if parent != folder and note.is_file():
                found.add(note.relative_to(folder).as_posix())
            if parent == folder:
                break
    return sorted(found, key=lambda p: (p != source.name, p))


def build_examples():
    src = raylib_source()
    out = SITE / 'examples'
    shutil.rmtree(out, ignore_errors=True)
    index = []
    for group in GROUPS:
        folder = src / 'examples' / group
        for source in sorted(folder.glob('*.c')):
            if source.stem in NO_EXAMPLE:
                continue
            files = example_files(folder, source)
            text = source.read_text('utf-8', 'replace')
            level = re.search(r'complexity rating:.*?(\d)/4', text)
            title = re.search(r'\*\s+raylib(?: \[\w+\])? examples? - (.+)', text)
            name = title.group(1).strip() if title else source.stem.replace('_', ' ')
            size = 0
            for f in files:
                to = out / group / f
                to.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(folder / f, to)
                size += to.stat().st_size
            picture = folder / f'{source.stem}.png'
            if picture.exists():
                shutil.copy2(picture, out / group / picture.name)
            index.append({'id': source.stem, 'group': group, 'title': name[0].upper() + name[1:], 'level': int(level.group(1)) if level else 0,
                          'picture': picture.exists(), 'size': size, 'files': files})
    (out / 'index.json').write_text(json.dumps(index, separators=(',', ':')))
    print(f'examples: {len(index)}')


def header_functions(path, prefix, header):
    """Functions of a header, with the comment behind or above each: [{name, ret, params, doc, group, header}]"""
    group = ''
    above = []
    out = []
    for line in path.read_text('utf-8').split('\n'):
        section = re.match(r'^// (.*?(?:functions?|Functions?|methods|controls?)\b.*)$', line) if header != 'raymath.h' else None
        module = re.match(r'^// (?:Module )?Functions (?:Declaration|Definition) - (.+)$', line) or re.match(r'^// (.+) Functions \(Module: \w+\)$', line)
        if module:
            group = module.group(1).strip()
        elif section and not re.match(r'^// (NOTE|WARNING)', line) and len(line) < 90:
            group = section.group(1).split(' (')[0].split(',')[0].split(' - ')[-1].rstrip(':')
            group = re.sub(r'(-related)? functions?\b', '', group).replace(' controls set', ' controls').replace('Input: ', 'Input: ')
        m = re.match(rf'^(?:{prefix})\s+(.+?)([A-Za-z_]\w*)\(([^)]*)\)\s*(?:;\s*(?://\s*(.*))?)?$', line)
        if m:
            ret, name, params, doc = m.groups()
            ret = ret.strip()
            fields = []
            for p in params.split(','):
                p = p.strip()
                q = re.match(r'^(.*?)(\w+)((?:\[\w*\])*)$', p)
                if p in ('void', '', '...') or not q:
                    if p == '...':
                        fields.append(['...', ''])
                    continue
                fields.append([(q.group(1).strip() + q.group(3)), q.group(2)])
            if header == 'rlgl.h':
                group = 'rlgl'
            group = group[:1].upper() + (group[1:] if header == 'raygui.h' else group[1:].replace(' Shapes', ' shapes').replace(' Drawing', ' drawing').replace(' System', ' system').replace(' Touch', ' touch').replace(' Handling', ' handling'))
            out.append({'name': name, 'ret': ret, 'params': fields, 'doc': (doc or ' '.join(above)).strip(), 'group': group, 'header': header})
        above = above + [line[2:].strip()] if line.startswith('//') and not re.match(r'^//[-=\s]', line[:3].replace('// ', '//')) else []
    return out


def build_docs():
    api = json.loads((raylib_source() / 'tools' / 'rlparser' / 'output' / 'raylib_api.json').read_text())
    raygui = BUILD / 'raygui.h'
    functions = header_functions(RAYLIB / 'raylib.h', 'RLAPI', 'raylib.h')
    functions += [{**f, 'group': f['group'] or 'Math'} for f in header_functions(RAYLIB / 'raymath.h', 'RMAPI', 'raymath.h')]
    functions += header_functions(RAYLIB / 'rlgl.h', 'RLAPI', 'rlgl.h')
    if raygui.exists():
        functions += header_functions(raygui, 'RAYGUIAPI', 'raygui.h')
    docs = {
        'version': RAYLIB_TAG,
        'functions': functions,
        'structs': [{'name': s['name'], 'doc': s['description'], 'fields': [[f['type'], f['name'], f['description']] for f in s['fields']]} for s in api['structs']],
        'enums': [{'name': e['name'], 'doc': e['description'], 'values': [[v['name'], v['value'], v['description']] for v in e['values']]} for e in api['enums']],
        'aliases': [[a['type'], a['name'], a['description']] for a in api['aliases']],
        'callbacks': [{'name': c['name'], 'ret': c['returnType'], 'params': [[p['type'], p['name']] for p in c.get('params', [])], 'doc': c['description']} for c in api['callbacks']],
        'colors': [[d['name'], [int(n) for n in re.findall(r'\d+', d['value'])], d['description']] for d in api['defines'] if d['type'] == 'COLOR'],
    }
    SITE.mkdir(parents=True, exist_ok=True)
    (SITE / 'docs.json').write_text(json.dumps(docs, separators=(',', ':'), ensure_ascii=False))
    print(f'docs: {len(functions)} functions')


# ---------------------------------------------------------------------------
# The site

def build_public():
    """What the site has besides the editor: Vite serves build/site as it is."""
    for name in ('player', 'toolchain'):
        shutil.rmtree(SITE / name, ignore_errors=True)
    shutil.copytree(BUILD / 'player', SITE / 'player')
    (SITE / 'toolchain').mkdir(parents=True)
    manifest = {}
    files = [*sorted((BUILD / 'toolchain').glob('*.gz')), *sorted((BUILD / 'toolchain').glob('*.pack')), BUILD / 'engine' / 'symbols.json']
    for f in files:
        data = f.read_bytes()
        shutil.copy2(f, SITE / 'toolchain' / f.name)
        manifest[f.name] = {'size': len(data), 'hash': hashlib.sha256(data).hexdigest()[:12]}
    (SITE / 'toolchain' / 'manifest.json').write_text(json.dumps(manifest))


def build_prebuilt():
    run(['node', 'tests/prebuild.mjs'], cwd=ROOT)


def build_site():
    build_public()
    run(['npm', 'run', 'build'], cwd=ROOT)
    total = sum(f.stat().st_size for f in DIST.rglob('*') if f.is_file())
    print(f'dist: {total/1e6:.0f} MB')


STEPS = {'engine': build_engine, 'toolchain': build_toolchain, 'player': build_player, 'examples': build_examples, 'docs': build_docs, 'prebuilt': build_prebuilt, 'site': build_site}
OTHER = {'public': build_public}  # for the development server

if __name__ == '__main__':
    unknown = [a for a in sys.argv[1:] if a not in STEPS and a not in OTHER]
    if unknown:
        sys.exit(__doc__.strip())
    for step in sys.argv[1:] or STEPS:
        {**STEPS, **OTHER}[step]()
