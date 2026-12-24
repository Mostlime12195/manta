// The name of a game that build.py compiled in advance: a hash of its code
// and of the options that change it.

const isCode = (path) => /\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inl|inc)$/i.test(path);

export async function prebuiltKey(files, options = {}) {
  const code = [...files].filter(([path, data]) => isCode(path) && typeof data === 'string').sort(([a], [b]) => (a < b ? -1 : 1));
  const { optimize, cStandard, cppStandard, defines, sources } = options;
  const text = JSON.stringify([code, optimize ?? null, cStandard ?? null, cppStandard ?? null, defines ?? null, sources ?? null]);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].slice(0, 10).map((b) => b.toString(16).padStart(2, '0')).join('');
}
