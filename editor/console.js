// The lines in the console.
import { shallowRef, triggerRef } from 'vue';

const MAX = 4000;
/** {id, level: log|error|warning|engine|note|crash, text, count, frames} */
export const lines = shallowRef([]);
let nextId = 0;

export function print(level, text, extra = {}) {
  const list = lines.value;
  const last = list.at(-1);
  if (last && last.level === level && last.text === text && !extra.frames) list[list.length - 1] = { ...last, count: last.count + 1 };
  else list.push({ id: ++nextId, level, text, count: 1, ...extra });
  if (list.length > MAX) list.splice(0, list.length - MAX);
  triggerRef(lines);
}
export function clearConsole() { lines.value = []; }

/** Text with the places in the project's files that it names: ['at ', {path, line, column, text}]. */
export function withLinks(text, has) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(/([\w./-]+\.(?:c|cc|cpp|cxx|h|hpp|inl|vs|fs|glsl|json)):(\d+)(?::(\d+))?/g)) {
    if (!has(m[1])) continue;
    out.push(text.slice(at, m.index), { path: m[1], line: +m[2], column: +(m[3] || 1), text: m[0] });
    at = m.index + m[0].length;
  }
  out.push(text.slice(at));
  return out.filter((x) => x !== '');
}
