// The code editor: CodeMirror, with clang behind its suggestions and marks.

import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, completionStatus, snippet, startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, insertBlankLine, toggleComment } from '@codemirror/commands';
import { cppLanguage } from '@codemirror/lang-cpp';
import { HighlightStyle, LanguageSupport, bracketMatching, codeFolding, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { lintGutter, lintKeymap, setDiagnostics } from '@codemirror/lint';
import { gotoLine, highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, crosshairCursor, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, highlightTrailingWhitespace, highlightWhitespace, hoverTooltip, keymap, lineNumbers, rectangularSelection, showTooltip } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { compiler, complete } from './compiler.js';
import { lookup, param, signature } from './docs.js';
import { h, isMac } from './dom.js';
import { baseName, isCode, isHeader, isShader } from './file-types.js';
import { offsetAt, placeAt } from './positions.js';
import { files, paths } from './project.js';
import { settings } from './settings.js';
import { allSymbols, findDefinition } from './symbols.js';

// ---------------------------------------------------------------------------
// Looks

const colors = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.character, t.special(t.string)], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--syn-number)' },
  { tag: [t.lineComment, t.blockComment], color: 'var(--syn-comment)' },
  { tag: [t.processingInstruction, t.meta], color: 'var(--syn-macro)' },
  { tag: [t.typeName, t.standard(t.typeName), t.className, t.namespace], color: 'var(--syn-type)' },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName)), t.function(t.propertyName)], color: 'var(--syn-function)' },
  { tag: t.propertyName, color: 'var(--syn-property)' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--syn-operator)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--editor-bg)', color: 'var(--syn-text)', fontSize: 'var(--editor-font-size)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.55' },
  '.cm-content': { fontVariantLigatures: 'none', caretColor: 'var(--fg)', padding: '6px 0 40vh' },
  '.cm-line': { padding: '0 12px 0 6px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--fg)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--selection)' },
  '.cm-gutters': { backgroundColor: 'var(--editor-bg)', color: 'var(--fg-subtle)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px', minWidth: '34px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--fg)' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-gutter-lint': { width: '14px' },
  '.cm-gutter-lint .cm-gutterElement': { padding: '0 0 0 4px' },
  '.cm-lint-marker': { width: '8px', height: '8px', marginTop: '.45em', borderRadius: '50%', content: 'none' },
  '.cm-lint-marker-error': { backgroundColor: 'var(--error)' },
  '.cm-lint-marker-warning': { backgroundColor: 'var(--warning)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-3)', border: 'none', color: 'var(--fg-muted)', padding: '0 6px', borderRadius: '3px' },
  '.cm-foldGutter .cm-gutterElement': { width: '14px', cursor: 'pointer' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--bracket)', outline: 'none' },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent', color: 'var(--error)' },
  '.cm-searchMatch': { backgroundColor: 'var(--search-match)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--search-current)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--same-word)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--error)', textDecorationSkipInk: 'none', textUnderlineOffset: '3px' },
  '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--warning)', textDecorationSkipInk: 'none', textUnderlineOffset: '3px' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border-strong)', borderRadius: '6px', boxShadow: 'var(--shadow)', overflow: 'hidden', zIndex: '40' },
  '.cm-tooltip-autocomplete.cm-tooltip > ul': { fontFamily: 'var(--font-mono)', fontSize: '12.5px', maxHeight: '19em', minWidth: '240px' },
  '.cm-tooltip-autocomplete.cm-tooltip > ul > li': { padding: '2px 8px 2px 4px', lineHeight: '1.55', display: 'flex', alignItems: 'baseline' },
  '.cm-tooltip-autocomplete.cm-tooltip > ul > li[aria-selected]': { backgroundColor: 'var(--accent-soft)', color: 'var(--fg)' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent-text)', fontWeight: '600' },
  '.cm-completionDetail': { color: 'var(--fg-subtle)', fontStyle: 'normal', marginLeft: 'auto', paddingLeft: '16px', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-completionIcon': { width: '1.1em', opacity: '.75', paddingRight: '.4em' },
  '.cm-tooltip.cm-completionInfo': { padding: '8px 10px', maxWidth: '380px', fontFamily: 'var(--font-ui)', fontSize: '12.5px' },
  '.cm-diagnostic': { padding: '6px 10px', borderLeft: '3px solid transparent', fontFamily: 'var(--font-ui)', fontSize: '12.5px', maxWidth: '560px', whiteSpace: 'pre-wrap' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--error)' },
  '.cm-diagnostic-warning': { borderLeftColor: 'var(--warning)' },
  '.cm-diagnosticAction': { font: 'inherit', fontWeight: '500', color: 'var(--accent-text)', background: 'transparent', border: '1px solid var(--border-strong)', borderRadius: '4px', padding: '1px 8px', margin: '4px 6px 0 0', display: 'inline-block', cursor: 'pointer' },
  '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--fg)', fontFamily: 'var(--font-ui)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-panel.cm-search, .cm-panel.cm-gotoLine': { padding: '6px 34px 6px 10px', fontSize: '12.5px' },
  '.cm-panel input[type=text], .cm-panel input:not([type]), .cm-textfield': { background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--border-strong)', borderRadius: '4px', padding: '3px 7px', fontSize: '12.5px', fontFamily: 'var(--font-mono)' },
  '.cm-panel .cm-button': { background: 'var(--surface-2)', backgroundImage: 'none', color: 'var(--fg)', border: '1px solid var(--border-strong)', borderRadius: '4px', padding: '3px 9px', fontSize: '12px', cursor: 'pointer' },
  '.cm-panel label': { color: 'var(--fg-muted)', fontSize: '12px' },
  '.cm-panel button[name=close]': { color: 'var(--fg-muted)', fontSize: '18px', right: '10px', top: '6px', cursor: 'pointer' },
  '.cm-raylib': { color: 'var(--syn-raylib)' },
  '.cm-crash-line': { backgroundColor: 'var(--error-soft)' },
  '.cm-link-target': { textDecoration: 'underline', cursor: 'pointer' },
});

// ---------------------------------------------------------------------------
// raylib's names in their own color, and color swatches

const NAMED = /\b(?:LIGHTGRAY|GRAY|DARKGRAY|YELLOW|GOLD|ORANGE|PINK|RED|MAROON|GREEN|LIME|DARKGREEN|SKYBLUE|BLUE|DARKBLUE|PURPLE|VIOLET|DARKPURPLE|BEIGE|BROWN|DARKBROWN|WHITE|BLACK|MAGENTA|RAYWHITE)\b/g;
const LITERAL = /(?:\(\s*Color\s*\)|\bCLITERAL\(\s*Color\s*\)|\bColor\s+\w+\s*=|\bColor(?=\s*\{))\s*\{\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d{1,3})\s*)?\}/g;
const hex = (c) => `#${c.slice(0, 3).map((n) => Math.min(255, n).toString(16).padStart(2, '0')).join('')}`;

class Swatch extends WidgetType {
  constructor(rgba, canEdit) { super(); this.rgba = rgba; this.canEdit = canEdit; }
  eq(other) { return other.canEdit === this.canEdit && other.rgba.join() === this.rgba.join(); }
  toDOM(view) {
    const [r, g, b, a = 255] = this.rgba;
    const color = `rgb(${r} ${g} ${b} / ${a / 255})`;
    if (!this.canEdit) return h('span', { class: 'cm-swatch', style: { backgroundColor: color } });
    const input = h('input', { type: 'color', value: hex(this.rgba), tabindex: '-1', 'aria-label': 'Change this color' });
    const el = h('label', { class: 'cm-swatch editable', title: 'Change this color', style: { backgroundColor: color } }, input);
    input.addEventListener('input', () => {
      const n = [1, 3, 5].map((i) => parseInt(input.value.slice(i, i + 2), 16));
      const from = view.posAtDOM(el);
      LITERAL.lastIndex = 0;
      const text = view.state.sliceDoc(from, from + 200);
      const m = LITERAL.exec(text);
      if (!m || m.index > 0) return;
      let at = from + m[0].indexOf('{') + 1;
      const changes = [];
      for (let i = 0; i < 3; i++) {
        const start = at + /^[\s,]*/.exec(text.slice(at - from))[0].length;
        const end = start + /^\d+/.exec(text.slice(start - from))[0].length;
        changes.push({ from: start, to: end, insert: String(n[i]) });
        at = end;
      }
      el.style.backgroundColor = `rgb(${n.join(' ')} / ${a / 255})`;
      view.dispatch({ changes, userEvent: 'input.color' });
    });
    return el;
  }
  // The picker is open while the color changes: keep the element.
  updateDOM(el, view, from) {
    if (!(from instanceof Swatch) || from.canEdit !== this.canEdit) return false;
    const [r, g, b, a = 255] = this.rgba;
    el.style.backgroundColor = `rgb(${r} ${g} ${b} / ${a / 255})`;
    return !this.canEdit || document.activeElement === el.querySelector('input');
  }
  ignoreEvent() { return true; }
}

const raylibMark = Decoration.mark({ class: 'cm-raylib' });

function decorate(view) {
  const ranges = [];
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to);
    syntaxTree(view.state).iterate({
      from, to,
      enter(n) {
        if (n.name !== 'Identifier' && n.name !== 'TypeIdentifier') return;
        const name = view.state.sliceDoc(n.from, n.to);
        if (lookup(name)) ranges.push(raylibMark.range(n.from, n.to));
      },
    });
    if (!settings.colorSwatches) continue;
    const isText = (pos) => /Comment|String|Directive/.test(syntaxTree(view.state).resolveInner(pos, 1).name);
    for (const m of text.matchAll(LITERAL)) {
      const pos = from + m.index;
      if (!isText(pos)) ranges.push(Decoration.widget({ widget: new Swatch(m.slice(1).filter((x) => x !== undefined).map(Number), true), side: -1 }).range(pos));
    }
    for (const m of text.matchAll(NAMED)) {
      const c = lookup(m[0]);
      const pos = from + m.index;
      if (c?.rgba && !isText(pos)) ranges.push(Decoration.widget({ widget: new Swatch(c.rgba, false), side: -1 }).range(pos));
    }
  }
  return Decoration.set(ranges, true);
}

const raylibNames = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = decorate(view); }
  update(u) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state) || u.transactions.some((tr) => tr.effects.some((e) => e.is(redecorate)))) this.decorations = decorate(u.view);
  }
}, { decorations: (v) => v.decorations });
const redecorate = StateEffect.define();

// ---------------------------------------------------------------------------
// The line where the game crashed

const setCrash = StateEffect.define();
const crashLine = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) if (e.is(setCrash)) return e.value ? Decoration.set([Decoration.line({ class: 'cm-crash-line' }).range(tr.state.doc.line(Math.min(e.value, tr.state.doc.lines)).from)]) : Decoration.none;
    return tr.docChanged ? Decoration.none : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ---------------------------------------------------------------------------
// Documentation

/** What's known about a name, as an element: raylib's documentation, or the project's own code. */
export function describe(name, path) {
  const d = lookup(name);
  if (d) {
    const el = h('div', { class: 'doc' });
    if (d.kind === 'function' || d.kind === 'callback') el.append(h('code', { class: 'doc-sig' }, signature(d)));
    else if (d.kind === 'struct') el.append(h('code', { class: 'doc-sig' }, `struct ${d.name}`), h('div', { class: 'doc-fields' }, d.fields.map(([type, field, doc]) => h('div', {}, h('code', {}, param([type, field])), doc ? h('span', {}, doc) : null))));
    else if (d.kind === 'enum') el.append(h('code', { class: 'doc-sig' }, `enum ${d.name}`), h('div', { class: 'doc-fields' }, d.values.slice(0, 40).map(([value, n, doc]) => h('div', {}, h('code', {}, `${value} = ${n}`), doc ? h('span', {}, doc) : null))));
    else if (d.kind === 'value') el.append(h('code', { class: 'doc-sig' }, `${d.name} = ${d.value}  (${d.enum})`));
    else if (d.kind === 'color') el.append(h('code', { class: 'doc-sig' }, h('span', { class: 'cm-swatch', style: { backgroundColor: `rgb(${d.rgba.slice(0, 3).join(' ')} / ${d.rgba[3] / 255})` } }), `${d.name} = { ${d.rgba.join(', ')} }`));
    else if (d.kind === 'alias') el.append(h('code', { class: 'doc-sig' }, `typedef ${d.type} ${d.name}`));
    if (d.doc) el.append(h('p', {}, d.doc));
    el.append(h('p', { class: 'doc-from' }, d.header || 'raylib.h'));
    return el;
  }
  const s = findDefinition(name, path);
  if (!s) return null;
  return h('div', { class: 'doc' }, h('code', { class: 'doc-sig' }, s.signature), s.doc ? h('p', {}, s.doc) : null, h('p', { class: 'doc-from' }, `${s.path}:${s.line}`));
}

const wordAt = (state, pos) => {
  const word = state.wordAt(pos);
  if (!word) return null;
  if (/Comment|String/.test(syntaxTree(state).resolveInner(pos, 0).name)) return null;
  return { from: word.from, to: word.to, name: state.sliceDoc(word.from, word.to) };
};

const hover = (path) => hoverTooltip((view, pos) => {
  if (!settings.hoverDocs) return null;
  const word = wordAt(view.state, pos);
  const el = word && describe(word.name, path());
  return el && { pos: word.from, end: word.to, above: true, create: () => ({ dom: el }) };
}, { hoverTime: 350 });

/** The call around a position: {name, open, index} */
function callAround(state, pos) {
  const from = Math.max(0, pos - 2000);
  const text = state.sliceDoc(from, pos);
  let depth = 0;
  let index = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text[i];
    if (c === '"') { // skip a string, backwards
      do { i--; } while (i >= 0 && !(text[i] === '"' && text[i - 1] !== '\\'));
      continue;
    }
    if (c === ')' || c === '}' || c === ']') depth++;
    else if (c === '(' || c === '{' || c === '[') {
      if (depth > 0) { depth--; continue; }
      if (c !== '(') { index = 0; continue; }
      const name = /([A-Za-z_]\w*)\s*$/.exec(text.slice(0, i))?.[1];
      return name && !/^(if|for|while|switch|return|sizeof)$/.test(name) ? { name, open: from + i, index } : null;
    } else if (c === ',' && depth === 0) index++;
    else if (c === ';' && depth === 0) return null;
  }
  return null;
}

/** The parameters of the function being called, above the cursor. */
const signatureHelp = (path) => {
  const make = (state) => {
    if (!settings.signatureHelp || !state.selection.main.empty) return null;
    const pos = state.selection.main.head;
    if (/Comment|String/.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
    const call = callAround(state, pos);
    if (!call) return null;
    const d = lookup(call.name);
    let parts;
    let doc = '';
    if (d?.params && d.kind !== 'callback') {
      parts = [`${d.ret}${d.ret.endsWith('*') ? '' : ' '}${d.name}(`, d.params.map(param)];
      doc = d.doc;
    } else {
      const s = findDefinition(call.name, path());
      if (s?.kind !== 'function') return null;
      const m = /^(.*?)\((.*)\)[^)]*$/s.exec(s.signature);
      if (!m) return null;
      parts = [`${m[1]}(`, m[2] === 'void' ? [] : m[2].split(/,\s*/)];
      doc = s.doc;
    }
    return { pos: call.open, above: true, strictSide: false, key: `${call.open}:${call.index}`, create: () => ({
      dom: h('div', { class: 'doc signature' }, h('code', { class: 'doc-sig' }, parts[0], parts[1].flatMap((p, i) => [i ? ', ' : '', h('span', { class: i === Math.min(call.index, parts[1].length - 1) ? 'current' : '' }, p)]), ')'), doc ? h('p', {}, doc) : null),
    }) };
  };
  return StateField.define({
    create: () => null, // only once something is typed or clicked
    update(value, tr) {
      if (!tr.docChanged && !tr.selection) return value;
      const next = make(tr.state);
      return next && value && next.key === value.key ? value : next;
    },
    provide: (f) => showTooltip.from(f),
  });
};

// ---------------------------------------------------------------------------
// Suggestions, from clang

const SNIPPETS = [
  ['main', 'A window and its loop', '#include "raylib.h"\n\nint main(void)\n{\n\tInitWindow(800, 450, "${My game}");\n\tSetTargetFPS(60);\n\n\twhile (!WindowShouldClose())\n\t{\n\t\tBeginDrawing();\n\t\tClearBackground(RAYWHITE);\n\t\t${}\n\t\tEndDrawing();\n\t}\n\n\tCloseWindow();\n\treturn 0;\n}\n'],
  ['fori', 'for loop that counts', 'for (int ${i} = 0; ${i} < ${count}; ${i}++)\n{\n\t${}\n}'],
  ['draw', 'BeginDrawing and EndDrawing', 'BeginDrawing();\n\tClearBackground(${RAYWHITE});\n\t${}\nEndDrawing();'],
  ['mode2d', 'BeginMode2D and EndMode2D', 'BeginMode2D(${camera});\n\t${}\nEndMode2D();'],
  ['mode3d', 'BeginMode3D and EndMode3D', 'BeginMode3D(${camera});\n\t${}\nEndMode3D();'],
  ['shadermode', 'BeginShaderMode and EndShaderMode', 'BeginShaderMode(${shader});\n\t${}\nEndShaderMode();'],
  ['texturemode', 'BeginTextureMode and EndTextureMode', 'BeginTextureMode(${target});\n\t${}\nEndTextureMode();'],
];

const TYPES = { function: 'function', constant: 'constant', variable: 'variable', type: 'type', snippet: 'keyword' };

function toOption(item, own) {
  const known = lookup(item.name);
  const option = { label: item.name, type: known?.kind === 'struct' || known?.kind === 'enum' ? 'class' : TYPES[item.kind], detail: item.type || '', boost: own.has(item.name) ? 30 : known ? 20 : item.kind === 'variable' ? 10 : 0 };
  if (item.kind === 'function' && !item.insert.includes('operator')) {
    // The parameters come as fields to fill in, unless there are none.
    const template = item.params.length ? `${item.name}(${item.params.map((p) => `\${${p.replace(/[{}$\\]/g, '')}}`).join(', ')})` : null;
    option.apply = (view, completion, from, to) => {
      if (view.state.sliceDoc(to, to + 1) === '(') view.dispatch({ changes: { from, to, insert: item.name }, selection: { anchor: from + item.name.length }, userEvent: 'input.complete' });
      else if (template && item.params.length <= 1 && !item.params[0]) view.dispatch({ changes: { from, to, insert: `${item.name}()` }, selection: { anchor: from + item.name.length + 1 }, userEvent: 'input.complete' });
      else if (item.params.length) {
        // Just the brackets: the signature above the line says what goes in.
        view.dispatch({ changes: { from, to, insert: `${item.name}()` }, selection: { anchor: from + item.name.length + 1 }, userEvent: 'input.complete' });
      } else view.dispatch({ changes: { from, to, insert: `${item.name}()` }, selection: { anchor: from + item.name.length + 2 }, userEvent: 'input.complete' });
    };
  }
  option.info = () => describe(item.name) || (item.doc || item.label !== item.name ? h('div', { class: 'doc' }, h('code', { class: 'doc-sig' }, `${item.type ? `${item.type} ` : ''}${item.label}`), item.doc ? h('p', {}, item.doc) : null) : null);
  return option;
}

const HEADERS = ['raylib.h', 'raymath.h', 'rlgl.h', 'raygui.h', 'stdio.h', 'stdlib.h', 'string.h', 'math.h', 'stdbool.h', 'stdint.h', 'time.h', 'ctype.h', 'limits.h', 'float.h', 'assert.h', 'errno.h', 'stdarg.h', 'stddef.h'];
const CPP_HEADERS = ['algorithm', 'array', 'chrono', 'cmath', 'cstdio', 'deque', 'format', 'fstream', 'functional', 'iostream', 'list', 'map', 'memory', 'numeric', 'optional', 'random', 'set', 'sstream', 'stdexcept', 'string', 'string_view', 'tuple', 'unordered_map', 'unordered_set', 'utility', 'variant', 'vector'];

const suggest = (path) => async (context) => {
  const { state, pos } = context;
  const file = path();
  if (!isCode(file)) return null;
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);

  const include = /^\s*#\s*include\s*(["<])([^">]*)$/.exec(before);
  if (include) {
    const cpp = /\.(cpp|cc|cxx|hpp)$/.test(file);
    const own = paths.value.filter((p) => isHeader(p) && p !== file);
    const names = include[1] === '"' ? [...own, ...HEADERS.slice(0, 4)] : [...HEADERS, ...(cpp ? CPP_HEADERS : [])];
    return { from: pos - include[2].length, options: names.map((label) => ({ label, type: 'text' })), validFor: /^[\w./]*$/ };
  }
  // The paths of the project's files, in a string.
  const string = /"([^"]*)$/.exec(before);
  if (string && /String/.test(syntaxTree(state).resolveInner(pos, -1).name)) {
    if (!context.explicit && !string[1]) return null;
    const list = paths.value.filter((p) => !isCode(p) && p !== 'manta.json');
    return list.length ? { from: pos - string[1].length, options: list.map((label) => ({ label, type: 'text' })), validFor: /^[^"]*$/ } : null;
  }
  if (/Comment|String/.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;

  const word = context.matchBefore(/[A-Za-z_]\w*$/);
  const member = /(\.|->|::)\s*[A-Za-z_]?\w*$/.test(before) && !/\d\.\w*$/.test(before);
  if (!context.explicit && !member && (!word || word.to - word.from < 2)) return null;
  if (compiler.state !== 'ready') return null;
  const from = word ? word.from : pos;
  const { line: row, column } = placeAt(state.doc, from);
  await new Promise((r) => { setTimeout(r, 0); }); // the change reaches the project first
  if (context.aborted) return null;
  let items = null;
  try { items = await complete(file, row, column); } catch { /* the compiler stopped */ }
  if (!items || context.aborted) return null;
  const own = new Set(allSymbols().map((s) => s.name));
  const options = items.filter((i) => i.kind !== 'overload' && i.kind !== 'snippet' && i.name).map((i) => toOption(i, own));
  if (!member) for (const [label, detail, code] of SNIPPETS) options.push(Object.assign({ label, detail, type: 'keyword', boost: -5 }, { apply: snippet(code) }));
  return { from, options, validFor: /^\w*$/ };
};

const plainWords = (context) => {
  // Shaders: the words that are in the file, and GLSL's own.
  const word = context.matchBefore(/[A-Za-z_]\w*$/);
  if (!word || (!context.explicit && word.to - word.from < 2)) return null;
  const words = new Set(GLSL);
  for (const m of context.state.doc.toString().matchAll(/[A-Za-z_]\w{2,}/g)) if (m.index !== word.from) words.add(m[0]);
  return { from: word.from, options: [...words].map((label) => ({ label, type: GLSL.includes(label) ? 'function' : 'text' })), validFor: /^\w*$/ };
};
const GLSL = 'abs acos all any asin atan ceil clamp cos cross dFdx dFdy degrees discard distance dot exp exp2 faceforward floor fract fwidth gl_FragCoord gl_FragDepth gl_Position inverse inversesqrt length log log2 mat2 mat3 mat4 max min mix mod normalize pow precision highp radians reflect refract round sampler2D samplerCube sign sin smoothstep sqrt step tan texelFetch texture textureSize transpose uniform varying vec2 vec3 vec4 fragTexCoord fragColor finalColor texture0 colDiffuse vertexPosition vertexTexCoord vertexNormal vertexColor mvp'.split(' ');

// ---------------------------------------------------------------------------

export class CodeEditor {
  /** on: {change(path, text), cursor(line, column, selected), follow(name, path), rename(name), format()} */
  constructor(parent, on) {
    this.on = on;
    this.path = '';
    this.states = new Map();
    this.scrolls = new Map();
    this.prefs = new Compartment();
    this.view = new EditorView({ parent });
    this.view.dom.style.display = 'none';
  }

  extensions(path) {
    const current = () => this.path;
    const code = isCode(path);
    return [
      this.prefs.of(this.preferences(path)),
      highlightSpecialChars(), history(), drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true),
      indentOnInput(), bracketMatching(), rectangularSelection(), crosshairCursor(), highlightSelectionMatches(), search({ top: true }),
      codeFolding(), foldGutter({ openText: '⌄', closedText: '›' }),
      code || isShader(path) || /\.json$/.test(path) ? [new LanguageSupport(cppLanguage), syntaxHighlighting(colors)] : [],
      code ? [lintGutter(), raylibNames, hover(current), signatureHelp(current), this.follow()] : [],
      crashLine, theme,
      keymap.of([
        ...closeBracketsKeymap,
        { key: 'Tab', run: acceptCompletion },
        { key: 'Shift-Enter', run: insertBlankLine },
        { key: 'Mod-/', run: toggleComment },
        { key: 'F12', run: () => this.followAtCursor() },
        { key: 'F2', run: () => this.renameAtCursor() },
        { key: 'Shift-Alt-f', run: () => { this.on.format(); return true; } },
        { key: 'Ctrl-g', run: gotoLine },
        { key: 'Mod-h', run: openSearchPanel },
        { key: 'Ctrl-Space', run: startCompletion },
        indentWithTab,
        // The palette and "run" have these.
        ...defaultKeymap.filter((k) => !['Mod-Enter', 'Mod-i'].includes(k.key)),
        ...searchKeymap.filter((k) => !['Mod-Shift-l'].includes(k.key)),
        ...historyKeymap, ...foldKeymap, ...completionKeymap, ...lintKeymap.filter((k) => k.key === 'F8'),
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) this.on.change(this.path, u.state.doc.toString());
        if (u.docChanged || u.selectionSet) this.report();
      }),
    ];
  }

  preferences(path) {
    const s = settings;
    return [
      s.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
      highlightActiveLine(),
      s.wordWrap ? EditorView.lineWrapping : [],
      s.showWhitespace ? [highlightWhitespace(), highlightTrailingWhitespace()] : [],
      s.closeBrackets ? closeBrackets() : [],
      isCode(path) || isShader(path) ? autocompletion({ override: [isCode(path) ? suggest(() => this.path) : plainWords], activateOnTyping: s.autocomplete, activateOnTypingDelay: 60, icons: true }) : [],
      indentUnit.of(s.insertSpaces ? ' '.repeat(s.tabSize) : '\t'),
      EditorState.tabSize.of(s.tabSize),
    ];
  }

  applySettings() {
    this.keep();
    for (const [path, state] of this.states) this.states.set(path, state.update({ effects: this.prefs.reconfigure(this.preferences(path)) }).state);
    if (this.path) this.view.setState(this.states.get(this.path));
    this.refresh();
  }

  refresh() { if (this.path) this.view.dispatch({ effects: redecorate.of(null) }); }
  keep() {
    if (!this.path) return;
    this.states.set(this.path, this.view.state);
    this.scrolls.set(this.path, this.view.scrollDOM.scrollTop);
  }

  open(path) {
    if (path === this.path) return;
    this.keep();
    this.path = path;
    const text = files.get(path);
    if (!this.states.has(path)) this.states.set(path, EditorState.create({ doc: text, extensions: this.extensions(path) }));
    this.view.setState(this.states.get(path));
    this.view.dom.style.display = '';
    if (this.view.state.doc.toString() !== text) this.setText(path, text);
    const top = this.scrolls.get(path) || 0;
    this.view.requestMeasure({ read: () => 0, write: () => { this.view.scrollDOM.scrollTop = top; } });
    this.report();
  }

  hide() {
    this.keep();
    this.path = '';
    this.view.dom.style.display = 'none';
  }

  forget(path) {
    this.states.delete(path);
    this.scrolls.delete(path);
    if (this.path === path) { this.path = ''; this.view.dom.style.display = 'none'; }
  }
  forgetAll() { for (const path of [...this.states.keys()]) this.forget(path); }
  moved(from, to) {
    this.keep();
    const state = this.states.get(from);
    if (this.path === from) { this.path = ''; this.view.dom.style.display = 'none'; }
    this.states.delete(from);
    if (state) this.states.set(to, EditorState.create({ doc: state.doc, selection: state.selection, extensions: this.extensions(to) }));
  }

  /** Another part of the editor changed a file: keep the history and the cursor. */
  setText(path, text) {
    const state = path === this.path ? this.view.state : this.states.get(path);
    if (!state) return;
    const old = state.doc.toString();
    if (old === text) return;
    // Only the part that differs, so that the cursor stays where it is.
    let from = 0;
    const max = Math.min(old.length, text.length);
    while (from < max && old[from] === text[from]) from++;
    let end = 0;
    while (end < max - from && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
    const change = { changes: { from, to: old.length - end, insert: text.slice(from, text.length - end) } };
    if (path === this.path) this.view.dispatch(change);
    else this.states.set(path, state.update(change).state);
  }

  report() {
    const { state } = this.view;
    const { head } = state.selection.main;
    const line = state.doc.lineAt(head);
    this.on.cursor(line.number, head - line.from + 1, state.selection.ranges.reduce((n, r) => n + r.to - r.from, 0));
  }

  focus() { this.view.focus(); }

  goTo(line, column = 1, length = 0) {
    const { doc } = this.view.state;
    const pos = offsetAt(doc, line, column);
    this.view.dispatch({ selection: EditorSelection.single(pos, Math.min(doc.length, pos + length)), effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    this.view.focus();
  }

  selectRange(from, to) {
    this.view.dispatch({ selection: EditorSelection.single(from, to), effects: EditorView.scrollIntoView(from, { y: 'center' }) });
    this.view.focus();
  }

  insert(text) {
    this.view.dispatch(this.view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' });
    this.view.focus();
  }

  setMarks(list) {
    if (!this.path) return;
    const { doc } = this.view.state;
    const marks = list.filter((p) => p.line && !p.crash).map((p) => {
      let from = offsetAt(doc, p.line, p.column);
      let to = from;
      const range = p.ranges?.find((r) => r.from[0] === p.line);
      if (range) { from = Math.min(from, offsetAt(doc, ...range.from)); to = offsetAt(doc, ...range.to); }
      if (to <= from) to = this.view.state.wordAt(from)?.to ?? Math.min(from + 1, doc.lineAt(from).to);
      if (to === from) from = Math.max(doc.lineAt(from).from, from - 1);
      const fixes = [...p.fixes, ...p.notes.flatMap((n) => n.fixes)].filter((f) => f.path === this.path);
      const notes = p.notes.map((n) => `${n.path && n.path !== this.path ? `${baseName(n.path)}:${n.line}: ` : ''}${n.message}`);
      return {
        from, to, severity: p.severity, message: [p.message[0].toUpperCase() + p.message.slice(1), ...notes].join('\n'),
        actions: fixes.length ? [{
          name: fixName(fixes),
          apply: (view) => {
            const at = (place) => offsetAt(view.state.doc, ...place);
            view.dispatch({ changes: fixes.map((f) => ({ from: at(f.from), to: at(f.to), insert: f.text })), userEvent: 'input.fix' });
          },
        }] : undefined,
      };
    });
    this.view.dispatch(setDiagnostics(this.view.state, marks));
    const crash = list.find((p) => p.crash);
    this.view.dispatch({ effects: setCrash.of(crash ? crash.line : 0) });
  }

  nameAtCursor() {
    if (!this.path) return '';
    const { state } = this.view;
    const { from, to } = state.selection.main;
    if (to > from) { const s = state.sliceDoc(from, to); return /^\w+$/.test(s) ? s : ''; }
    return wordAt(state, from)?.name || '';
  }

  followAtCursor() {
    const { state } = this.view;
    const line = state.doc.lineAt(state.selection.main.head);
    const include = /^\s*#\s*include\s*"([^"]+)"/.exec(line.text);
    if (include) this.on.follow('', include[1]);
    else if (this.nameAtCursor()) this.on.follow(this.nameAtCursor(), '');
    return true;
  }
  renameAtCursor() {
    const name = this.nameAtCursor();
    if (name) this.on.rename(name);
    return true;
  }

  /** Ctrl or ⌘ and a click goes to a definition. */
  follow() {
    return EditorView.domEventHandlers({
      mousedown: (e, view) => {
        if (!(isMac ? e.metaKey : e.ctrlKey) || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null) return false;
        const include = /^\s*#\s*include\s*"([^"]+)"/.exec(view.state.doc.lineAt(pos).text);
        const word = wordAt(view.state, pos);
        if (!include && !(word && (lookup(word.name) || findDefinition(word.name)))) return false; // adds a cursor
        e.preventDefault();
        this.on.follow(word?.name || '', include?.[1] || '');
        return true;
      },
    });
  }

  find() { openSearchPanel(this.view); }
  suggesting() { return completionStatus(this.view.state) !== null; }
}

function fixName(fixes) {
  const f = fixes[0];
  if (fixes.length > 1) return 'Fix it';
  if (!f.text) return 'Remove it';
  const same = f.from[0] === f.to[0] && f.from[1] === f.to[1];
  return `${same ? 'Insert' : 'Change to'} ${f.text.trim().slice(0, 40)}`;
}
