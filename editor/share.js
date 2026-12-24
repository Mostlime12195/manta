// A project in a link: its files, compressed, after the #. No server keeps it.

import { deflateSync, inflateSync } from 'fflate';
import { createProject, files, project } from './project.js';
import { toast } from './ui.js';

const encoder = new TextEncoder();
const toUrl = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromUrl = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function shareLink() {
  const contents = {};
  for (const [path, data] of files) contents[path] = typeof data === 'string' ? data : { b: toUrl(data) };
  const packed = deflateSync(encoder.encode(JSON.stringify({ name: project.name, files: contents })), { level: 9 });
  return `${location.origin}${location.pathname}#project=${toUrl(packed)}`;
}

/** Opens the project in this page's link, as a copy. */
export async function openShared() {
  const m = /^#project=([\w-]+)$/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const { name, files: contents } = JSON.parse(new TextDecoder().decode(inflateSync(fromUrl(m[1]))));
    const list = Object.entries(contents).filter(([p]) => typeof p === 'string' && p && !p.startsWith('/') && !p.split('/').includes('..'));
    await createProject(String(name).slice(0, 80) || 'Shared project', new Map(list.map(([p, d]) => [p, typeof d === 'string' ? d : fromUrl(d.b)])), 'shared');
    toast('The shared project was added to yours as a copy.');
    return true;
  } catch {
    toast('The link is damaged: some of it may be missing.', { type: 'error', timeout: 0 });
    return false;
  }
}
addEventListener('hashchange', openShared);
