// Games that come compiled with the site (tests/prebuild.mjs): the starters
// and the examples, as long as their code hasn't changed.
import { prebuiltKey } from '../toolchain/prebuilt-key.js';

let index = null;

export async function prebuilt(files, options) {
  try {
    index ??= fetch('prebuilt/index.json').then((r) => r.json()).then((list) => new Set(list));
    const key = await prebuiltKey(files, options);
    if (!(await index).has(key)) return null;
    return await WebAssembly.compile(await (await fetch(`prebuilt/${key}.wasm`)).arrayBuffer());
  } catch {
    return null;
  }
}
