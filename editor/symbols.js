// What the project's own code defines, for "go to definition", "go to
// symbol", hover and rename. Read from the syntax tree of each file.
import { cppLanguage } from '@codemirror/lang-cpp';
import { files, paths } from './project.js';
import { isCode } from './file-types.js';

const cache = new Map(); // path -> {text, symbols}

function read(text) {
  const symbols = [];
  const tree = cppLanguage.parser.parse(text);
  const lineStarts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lineStarts.push(i + 1);
  const lineOf = (pos) => { let a = 0; let b = lineStarts.length; while (b - a > 1) { const m = (a + b) >> 1; if (lineStarts[m] <= pos) a = m; else b = m; } return a; };
  const add = (kind, node, whole, strength) => {
    const line = lineOf(node.from);
    const start = lineOf(whole.from);
    // The comment right above it.
    const doc = [];
    for (let l = start - 1; l >= 0; l--) {
      const s = text.slice(lineStarts[l], lineStarts[l + 1] ?? text.length).trim();
      if (/^(\/\/|\/\*|\*)/.test(s) || s.endsWith('*/')) doc.unshift(s.replace(/^(\/\/+|\/\*+|\*+(?!\/))\s?|\s*\*+\/$/g, ''));
      else break;
    }
    const body = whole.getChild?.('CompoundStatement') || whole.getChild?.('FieldDeclarationList');
    const signature = text.slice(whole.from, kind === 'function' && body ? body.from : Math.min(whole.to, whole.from + 300)).trim().replace(/\s+/g, ' ');
    symbols.push({
      name: text.slice(node.from, node.to), kind, strength, line: line + 1, column: node.from - lineStarts[line] + 1,
      signature: kind === 'function' ? signature.replace(/;$/, '') : signature.slice(0, 200), doc: doc.filter((d) => !/^[-=*/\s]*$/.test(d)).join('\n'),
    });
  };
  const innermost = (node) => {
    // The name in a declarator: int *(*name)[4], Class::name.
    let found = null;
    node.cursor().iterate((n) => {
      if (found || n.name === 'ParameterList' || n.name === 'ArgumentList' || n.name === 'CompoundStatement' || n.name === 'InitializerList') return false;
      if (n.name === 'ScopedIdentifier') { found = n.node.lastChild; return false; }
      if (n.name === 'Identifier' || n.name === 'FieldIdentifier') { found = n.node; return false; }
      return undefined;
    });
    return found;
  };
  tree.iterate({
    enter(n) {
      const node = n.node;
      if (n.name === 'FunctionDefinition') {
        const d = declarator(node);
        const name = d && innermost(d);
        if (name) add('function', name, node, 3);
        return undefined;
      }
      if (/^(Struct|Class|Union|Enum)Specifier$/.test(n.name)) {
        const name = node.getChild('TypeIdentifier');
        if (name && (node.getChild('FieldDeclarationList') || node.getChild('EnumeratorList'))) add('type', name, node, 3);
        return undefined;
      }
      if (n.name === 'TypeDefinition') {
        const all = node.getChildren('TypeIdentifier');
        if (all.length) add('type', all.at(-1), node, 2);
        return undefined;
      }
      if (n.name === 'Enumerator') { add('value', node.firstChild, node, 3); return false; }
      if (n.name === 'Declaration' || n.name === 'FieldDeclaration') {
        const parent = node.parent?.name;
        const field = n.name === 'FieldDeclaration';
        const global = parent === 'Program' || parent === 'DeclarationList' || parent === 'PreprocDirective';
        if (!global && !field) return false;
        const d = node.getChild('FunctionDeclarator') || node.getChild('PointerDeclarator')?.getChild('FunctionDeclarator');
        if (d) { const name = innermost(d); if (name) add('function', name, node, 1); return field ? false : undefined; }
        for (let c = node.firstChild; c; c = c.nextSibling) {
          if (/^(Identifier|FieldIdentifier|InitDeclarator|ArrayDeclarator|PointerDeclarator)$/.test(c.name)) { const name = innermost(c) || c; add(field ? 'field' : 'variable', name, node, 2); }
        }
      }
      return undefined;
    },
  });
  for (const m of text.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)/gm)) {
    const from = m.index + m[0].length - m[1].length;
    add('macro', { from, to: from + m[1].length }, { from: m.index, to: text.indexOf('\n', from) < 0 ? text.length : text.indexOf('\n', from) }, 3);
  }
  return symbols.sort((a, b) => a.line - b.line);
}

const declarator = (node) => {
  let d = node.getChild('FunctionDeclarator');
  for (let c = node; !d && c;) { c = c.getChild('PointerDeclarator') || c.getChild('ReferenceDeclarator'); d = c?.getChild('FunctionDeclarator'); }
  return d;
};

export function symbolsOf(path) {
  const text = files.get(path);
  if (typeof text !== 'string' || !isCode(path)) return [];
  const old = cache.get(path);
  if (old?.text === text) return old.symbols;
  let symbols = [];
  try { symbols = read(text).map((s) => ({ ...s, path })); } catch (e) { console.warn(e); }
  cache.set(path, { text, symbols });
  return symbols;
}

export const allSymbols = () => paths.value.filter(isCode).flatMap(symbolsOf);

/** The best place where a name is defined: this file first, definitions before declarations. */
export function findDefinition(name, from = '') {
  const found = allSymbols().filter((s) => s.name === name);
  return found.sort((a, b) => b.strength - a.strength || (b.path === from) - (a.path === from))[0] || null;
}

/** Every place in the project where a name is used as a name (not in comments or strings): [{path, from, to, line}]. */
export function usesOf(name) {
  const uses = [];
  for (const path of paths.value.filter(isCode)) {
    const text = files.get(path);
    if (typeof text !== 'string' || !text.includes(name)) continue;
    const skip = [];
    cppLanguage.parser.parse(text).iterate({ enter(n) { if (/^(LineComment|BlockComment|String|RawString|CharLiteral|SystemLibString)$/.test(n.name)) { skip.push([n.from, n.to]); return false; } return undefined; } });
    for (const m of text.matchAll(new RegExp(`\\b${name}\\b`, 'g'))) {
      if (skip.some(([a, b]) => m.index >= a && m.index < b)) continue;
      uses.push({ path, from: m.index, to: m.index + name.length, line: text.slice(0, m.index).split('\n').length });
    }
  }
  return uses;
}
