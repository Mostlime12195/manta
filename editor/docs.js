// raylib's documentation, from the comments in its headers (build.py docs).
import { shallowRef } from 'vue';

export const docs = shallowRef(null); // {functions, structs, enums, aliases, callbacks, colors}
let names = new Map();

export async function loadDocs() {
  const data = await (await fetch('docs.json')).json();
  names = new Map();
  for (const f of data.functions) names.set(f.name, { kind: 'function', ...f });
  for (const s of data.structs) names.set(s.name, { kind: 'struct', ...s });
  for (const e of data.enums) {
    names.set(e.name, { kind: 'enum', ...e });
    for (const [name, value, doc] of e.values) names.set(name, { kind: 'value', name, value, doc, enum: e.name });
  }
  for (const [type, name, doc] of data.aliases) names.set(name, { kind: 'alias', name, type, doc });
  for (const c of data.callbacks) names.set(c.name, { kind: 'callback', ...c });
  for (const [name, rgba, doc] of data.colors) names.set(name, { kind: 'color', name, rgba, doc });
  docs.value = data;
}

export const lookup = (name) => names.get(name) || null;
export const signature = (f) => `${f.ret}${f.ret.endsWith('*') ? '' : ' '}${f.name}(${f.params.map(param).join(', ') || 'void'})`;
export const param = ([type, name]) => {
  const array = /(\[.*)$/.exec(type);
  if (array) return `${type.slice(0, array.index)} ${name}${array[1]}`;
  return type.endsWith('*') || !name ? type + name : `${type} ${name}`;
};
