// What a new project can start from: the starters in templates/, and
// raylib's examples.

const pictures = import.meta.glob('./pictures/*.jpg', { query: '?url', import: 'default', eager: true });
const raw = import.meta.glob('./templates/**/*', { query: '?raw', import: 'default' });

export const STARTERS = [
  { id: 'window', name: 'Window', text: 'A window, a loop, and a ball that moves.' },
  { id: 'platformer', name: 'Platformer', text: 'Tiles, coins, spikes, and a camera that follows.' },
  { id: 'shooter', name: 'Shooter', text: 'Rocks to shoot, with waves, sparks and a score.' },
  { id: 'maze', name: '3D maze', text: 'Walk through a random maze in first person.' },
  { id: 'snake', name: 'Snake in C++', text: 'Classes, headers, and the standard library.' },
  { id: 'shader', name: 'Shader', text: 'A fragment shader that fills the window.' },
  { id: 'gui', name: 'Buttons and sliders', text: 'A small tool with raygui.' },
];

for (const s of STARTERS) s.picture = pictures[`./pictures/${s.id}.jpg`];

export async function starterFiles(id) {
  const start = `./templates/${id}/`;
  const names = Object.keys(raw).filter((p) => p.startsWith(start));
  return new Map(await Promise.all(names.map(async (p) => [p.slice(start.length), await raw[p]()])));
}

let index = null;
/** raylib's examples: [{id, group, title, level, picture, size, files}] */
export function examples() {
  index ??= fetch('examples/index.json').then((r) => r.json());
  index.catch(() => { index = null; });
  return index;
}

export async function exampleFiles(example, decode) {
  return new Map(await Promise.all(example.files.map(async (path) => {
    const res = await fetch(`examples/${example.group}/${path}`);
    if (!res.ok) throw new Error(`${path} could not be downloaded.`);
    return [path, decode(path, new Uint8Array(await res.arrayBuffer()))];
  })));
}
