// Small helpers for things outside Vue: the asset tools' dialogs, tooltips in
// the code editor, downloads.

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** An element: h('p', {class: 'x', onclick}, 'text', child). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export function formatBytes(n) {
  if (n < 1000) return `${n} B`;
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB`;
  return `${(n / 1e6).toFixed(1)} MB`;
}

export function timeAgo(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  if (m < 60 * 24 * 14) return `${Math.round(m / 60 / 24)} d ago`;
  return new Date(t).toLocaleDateString();
}

/** 'Mod+Shift+P' as this computer writes it: ⇧⌘P or Ctrl+Shift+P. */
export function keyLabel(keys) {
  if (!keys) return '';
  if (!isMac) return keys.replace('Mod', 'Ctrl');
  const parts = keys.split('+');
  const key = parts.pop() || '+';
  const signs = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘' };
  return ['Ctrl', 'Alt', 'Shift', 'Mod'].filter((p) => parts.includes(p)).map((p) => signs[p]).join('') + ({ Enter: '↩', Backspace: '⌫' }[key] || key);
}

/** Lets the user choose files. Resolves with an array, empty when cancelled. */
export function pickFiles({ accept = '', multiple = true, folder = false } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, webkitdirectory: folder });
    input.addEventListener('change', () => resolve([...input.files]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const toBytes = (data) => (typeof data === 'string' ? encoder.encode(data) : data);
export const toText = (data) => (typeof data === 'string' ? data : decoder.decode(data));
