// clang counts columns in bytes, the editor in characters. They differ on
// lines with text such as "é" or "→".
const encoder = new TextEncoder();
const ascii = (s) => !/[^\x00-\x7f]/.test(s);

/** The place in a document of clang's line and column (both from 1). */
export function offsetAt(doc, line, column) {
  if (line < 1) return 0;
  if (line > doc.lines) return doc.length;
  const l = doc.line(line);
  if (ascii(l.text)) return Math.min(l.from + column - 1, l.to);
  let bytes = 1;
  let i = 0;
  for (const c of l.text) {
    if (bytes >= column) break;
    bytes += encoder.encode(c).length;
    i += c.length;
  }
  return l.from + i;
}

export function placeAt(doc, pos) {
  const l = doc.lineAt(pos);
  const before = l.text.slice(0, pos - l.from);
  return { line: l.number, column: 1 + (ascii(before) ? before.length : encoder.encode(before).length) };
}
