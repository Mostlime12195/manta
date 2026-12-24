// Formatting with clang-format, which loads the first time it's used (0.9 MB).
import { settings } from './settings.js';
import { files } from './project.js';

let loading = null;

// How raylib's own code looks, more or less.
const RAYLIB = {
  BasedOnStyle: 'LLVM', BreakBeforeBraces: 'Allman', ColumnLimit: 0, IndentCaseLabels: true, AllowShortFunctionsOnASingleLine: 'All',
  AllowShortIfStatementsOnASingleLine: 'WithoutElse', AllowShortLoopsOnASingleLine: true, AllowShortBlocksOnASingleLine: 'Always', AllowShortCaseLabelsOnASingleLine: true,
  Cpp11BracedListStyle: false, SortIncludes: 'Never', SpacesBeforeTrailingComments: 4, AlignConsecutiveMacros: 'Consecutive', PointerAlignment: 'Right', ReflowComments: false,
};

export async function format(text, path) {
  loading ??= import('@wasm-fmt/clang-format/vite').then(async (m) => { await m.default(); return m; });
  loading.catch(() => { loading = null; });
  const { format: run } = await loading;
  const own = files.get('.clang-format');
  const indent = { IndentWidth: settings.tabSize, TabWidth: settings.tabSize, UseTab: settings.insertSpaces ? 'Never' : 'ForIndentation' };
  const style = typeof own === 'string' ? own : JSON.stringify({ ...(settings.formatStyle === 'raylib' ? RAYLIB : { BasedOnStyle: settings.formatStyle, SortIncludes: 'Never' }), ...indent });
  return run(text, /\.(vs|fs|glsl|vert|frag)$/.test(path) ? 'main.c' : /\.h$/.test(path) ? 'main.cc' : `main.${path.split('.').pop()}`, style);
}
