// Exports: a web page (as a zip for itch.io, or in one HTML file), a project
// for a computer (CMake), and the files as they are.

import { gzipSync, zipSync } from 'fflate';
import { buildForExport, setProblems } from './compiler.js';
import { download, toBytes } from './dom.js';
import { isCode } from './file-types.js';
import { fileName } from './game.js';
import { config, files, project } from './project.js';
import { settings } from './settings.js';

const encoder = new TextEncoder();
const text = (s) => encoder.encode(s);
const zip = (contents, name) => download(new Blob([zipSync(contents, { level: 6 })], { type: 'application/zip' }), name);
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const title = () => config.value.title || project.name;

/** The format that toolchain/pack.js reads. */
function pack(contents) {
  const index = text(JSON.stringify([...contents].map(([p, d]) => [p, d.length])));
  const size = [...contents.values()].reduce((n, d) => n + d.length, 4 + index.length);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, index.length, true);
  out.set(index, 4);
  let at = 4 + index.length;
  for (const d of contents.values()) { out.set(d, at); at += d.length; }
  return gzipSync(out, { level: 9 });
}

/** What the game may load: not its code, nor the asset tools' sources. */
export const isGameFile = (path) => !isCode(path) && !/\.(sfx|song|md)$/i.test(path) && !/^(manta\.json|CMakeLists\.txt|Makefile|\.clang-format|\.gitignore)$/.test(path);

async function gamePack() {
  const built = await buildForExport();
  if (!built.ok) {
    setProblems(built.diagnostics);
    throw new Error('The game has errors. Fix them, then export it again.');
  }
  const contents = new Map([
    ['manta/game.json', text(JSON.stringify({ title: title(), saveKey: project.id, scaling: settings.scaling }))],
    ['manta/game.wasm', built.wasm],
  ]);
  for (const [path, data] of files) if (isGameFile(path)) contents.set(`files/${path}`, toBytes(data));
  return pack(contents);
}

const player = async (name) => {
  const res = await fetch(`player/${name}`);
  if (!res.ok) throw new Error(`${name} could not be downloaded.`);
  return new Uint8Array(await res.arrayBuffer());
};
const PLAYER = ['player.html', 'player.css', 'player.js', 'pack.js', 'saves.js', 'engine.mjs', 'engine.wasm.gz', 'icon.svg'];
const loadPlayer = async () => Object.fromEntries(await Promise.all(PLAYER.map(async (n) => [n, await player(n)])));

const GAME_HERE = '<!-- game --><!-- An exported game has <meta name="manta-game" content="game.pack"> here. -->';
function page(html, metas) {
  return new TextDecoder().decode(html)
    .replace('<title>Manta player</title>', `<title>${escapeHtml(title())}</title>`)
    .replace(GAME_HERE, metas);
}

/** A zip with index.html, as itch.io and other hosts take it. */
export async function exportWeb() {
  const [game, { 'player.html': html, ...rest }] = await Promise.all([gamePack(), loadPlayer()]);
  // If a server unpacks .gz files by itself, these sizes are too small: the bar is full early.
  const size = game.length + rest['engine.wasm.gz'].length;
  zip({
    'index.html': text(page(html, `<meta name="manta-game" content="game.pack">\n<meta name="manta-size" content="${size}">`)),
    ...rest,
    'engine.wasm.gz': [rest['engine.wasm.gz'], { level: 0 }],
    'game.pack': [game, { level: 0 }],
  }, `${fileName()}-web.zip`);
}

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

/** Everything in one HTML file, which also works without a server. */
export async function exportHtml() {
  const [game, p] = await Promise.all([gamePack(), loadPlayer()]);
  const js = (name) => `data:text/javascript;base64,${base64(p[name])}`;
  const data = (bytes) => `data:application/octet-stream;base64,${base64(bytes)}`;
  // engine.mjs asks where it is, to find a file that it doesn't need here.
  p['engine.mjs'] = text(new TextDecoder().decode(p['engine.mjs']).replaceAll('import.meta.url', 'document.baseURI'));
  const code = new TextDecoder().decode(p['player.js']).replace(/<\/script/g, '<\\/script')
    .replace("from './pack.js'", `from '${js('pack.js')}'`).replace("from './saves.js'", `from '${js('saves.js')}'`).replaceAll("import('./engine.mjs')", `import('${js('engine.mjs')}')`);
  const html = page(p['player.html'], `<meta name="manta-game" content="${data(game)}">\n<meta name="manta-engine" content="${data(p['engine.wasm.gz'])}">`)
    .replace('href="icon.svg"', () => `href="data:image/svg+xml;base64,${base64(p['icon.svg'])}"`)
    .replace('<link rel="stylesheet" href="player.css">', () => `<style>${new TextDecoder().decode(p['player.css'])}</style>`)
    .replace('<script type="module" src="player.js"></script>', () => `<script type="module">${code}</script>`);
  download(new Blob([html], { type: 'text/html' }), `${fileName()}.html`);
}

/** The files, with a CMakeLists.txt that downloads raylib and builds the game for a computer. */
export function exportDesktop() {
  // CMake has targets of its own with these names.
  const name = fileName().replace(/^(all|clean|help|install|test|package|raylib)$/, '$1-game');
  const c = config.value;
  const code = [...files.keys()].filter((p) => /\.(c|cc|cpp|cxx)$/i.test(p));
  const sources = c.sources?.length ? c.sources : code;
  const cpp = code.some((p) => !/\.c$/i.test(p));
  const folders = [...new Set([...files.keys()].filter(isGameFile).map((p) => p.split('/')[0]))];
  const std = (s, fallback) => /(\d+)$/.exec(s || '')?.[1] || fallback;
  const raygui = [...files.values()].some((t) => typeof t === 'string' && /#\s*include\s*[<"]raygui\.h/.test(t)) && !files.has('raygui.h');
  const isFolder = (f) => [...files.keys()].some((p) => p.startsWith(`${f}/`));
  const copies = folders.map((f) => `add_custom_command(TARGET ${name} POST_BUILD COMMAND \${CMAKE_COMMAND} -E copy${isFolder(f) ? '_directory' : ''} "\${CMAKE_SOURCE_DIR}/${f}" "$<TARGET_FILE_DIR:${name}>/${f}")`);
  const cmake = `cmake_minimum_required(VERSION 3.22)
project(${name} C${cpp ? ' CXX' : ''})

set(CMAKE_C_STANDARD ${std(c.cStandard, 17)})${cpp ? `\nset(CMAKE_CXX_STANDARD ${std(c.cppStandard, 20)})` : ''}
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

include(FetchContent)
FetchContent_Declare(raylib GIT_REPOSITORY https://github.com/raysan5/raylib.git GIT_TAG 6.2 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(raylib)
${raygui ? 'file(DOWNLOAD https://raw.githubusercontent.com/raysan5/raygui/5.0/src/raygui.h ${CMAKE_BINARY_DIR}/include/raygui.h)\n' : ''}
add_executable(${name}
${sources.map((s) => `  ${s}`).join('\n')}
)
target_include_directories(${name} PRIVATE . include src${raygui ? ' ${CMAKE_BINARY_DIR}/include' : ''})
target_link_libraries(${name} PRIVATE raylib)
${c.defines?.length ? `target_compile_definitions(${name} PRIVATE ${c.defines.join(' ')})\n` : ''}${copies.length ? `
# The game looks for its files next to itself.
${copies.join('\n')}
` : ''}`;
  const readme = `# ${title()}

A raylib game. To build it you need CMake and a C compiler.

    cmake -B build
    cmake --build build --config Release

The first command downloads raylib 6.2. The game is then in the build folder
(with Visual Studio, in build/Release).
${/linux/i.test(navigator.platform) ? '\nOn Linux, raylib needs a few packages: https://github.com/raysan5/raylib/wiki/Working-on-GNU-Linux\n' : ''}`;
  const contents = Object.fromEntries([...files].map(([p, d]) => [`${name}/${p}`, toBytes(d)]));
  if (!files.has('CMakeLists.txt')) contents[`${name}/CMakeLists.txt`] = text(cmake);
  if (!files.has('README.md')) contents[`${name}/README.md`] = text(readme);
  if (!files.has('.gitignore')) contents[`${name}/.gitignore`] = text('build/\n');
  zip(contents, `${name}-desktop.zip`);
}

export function exportProject() {
  zip(Object.fromEntries([...files].map(([p, d]) => [p, toBytes(d)])), `${fileName()}.zip`);
}
