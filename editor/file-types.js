// What a file is, by its name.

const TEXT = /\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inl|inc|vs|fs|vert|frag|glsl|txt|md|json|csv|tsv|ini|cfg|toml|yaml|yml|xml|svg|html|css|js|lua|py|sh|mtl|obj|fnt|gltf|tmx|tsx|tmj|tsj|ldtk|rgs|rtsp|cmake|sfx|song|log|gitignore)$/i;
const TEXT_NAMES = /(^|\/)(Makefile|CMakeLists\.txt|LICENSE|README|\.gitignore|\.clang-format)$/i;

export const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const extension = (path) => /\.([^./]+)$/.exec(path)?.[1].toLowerCase() || '';

export const isCode = (path) => /\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inl|inc)$/i.test(path);
export const isHeader = (path) => /\.(h|hh|hpp|hxx|inl|inc)$/i.test(path);
export const isShader = (path) => /\.(vs|fs|vert|frag|glsl)$/i.test(path);
export const isTextPath = (path) => TEXT.test(path) || TEXT_NAMES.test(path);

/** 'code' (the text editor), 'image', 'audio', 'font', 'model' or 'binary'. */
export function kindOf(path, data) {
  const ext = extension(path);
  if (/^(png|jpe?g|gif|bmp|webp|svg|ico)$/.test(ext) && typeof data !== 'string') return 'image';
  if (/^(wav|ogg|mp3|flac)$/.test(ext)) return 'audio';
  if (/^(ttf|otf|woff2?)$/.test(ext)) return 'font';
  if (typeof data === 'string') return 'code';
  return 'binary';
}

/** A file's bytes as this project keeps them: text as a string, the rest as bytes. */
export function decodeFile(path, bytes) {
  const text = isTextPath(path);
  if (!text && bytes.length > 200000) return bytes;
  if (!text && (extension(path) || bytes.includes(0))) return bytes;
  if (text && bytes.length > 2e6) return bytes; // a big .obj: too much for the text editor
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n/g, '\n');
  } catch {
    return bytes;
  }
}

/** 'src/../a//b.c' -> 'a/b.c'; null if it leaves the project. */
export function cleanPath(path) {
  const out = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!out.pop()) return null; } else out.push(part);
  }
  return out.join('/');
}

export function pathProblem(path, exists) {
  if (!path) return 'Type a name.';
  if (/[<>:"|?*\\]/.test(path)) return 'A name can\'t have any of these: < > : " | ? * \\';
  if (path.startsWith('/') || path.endsWith('/') || path.split('/').some((p) => !p || p === '.' || p === '..')) return 'That is not a path in the project.';
  if (exists?.(path)) return `${path} already exists.`;
  return '';
}
