// Desktop GLSL to GLSL ES, so that shaders written for desktop raylib
// (#version 330) compile in WebGL 2. The two languages are close: the
// version line, precision, a few qualifiers, and GLSL ES never turns a whole
// number into a float by itself.
//
// This file is part of the engine (build.py wraps it) and of the tests.

// uniform vec2 size = vec2(800, 450);
const UNIFORM_VALUE = /(\buniform\s+(?:(?:highp|mediump|lowp)\s+)?)(\w+)\s+(\w+)(\s*\[[^\]]*\])?\s*=\s*([^;]+);/g;

/**
 * The values that uniforms have from the start, which GLSL ES doesn't have:
 * [{name, type, count, values}], to set once the program is linked.
 */
export function uniformValues(code) {
  const out = [];
  if (/^[ \t]*#[ \t]*version[ \t]+\d+[ \t]*es\b/m.test(code)) return out;
  const plain = code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  for (const [, , type, name, array, text] of plain.matchAll(UNIFORM_VALUE)) {
    const size = { float: 1, int: 1, uint: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4, ivec2: 2, ivec3: 3, ivec4: 4, mat2: 4, mat3: 9, mat4: 16 }[type];
    let values = (text.replace(/\b\w*[A-Za-z]\w*\s*(?:\[[^\]]*\]\s*)?(?=\()/g, '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|\btrue\b|\bfalse\b/g) || []).map((v) => (v === 'true' ? 1 : v === 'false' ? 0 : +v));
    if (!size || !values.length) continue;
    if (type.startsWith('mat') && values.length === 1) values = Array.from({ length: size }, (_, i) => (i % (Math.sqrt(size) + 1) === 0 ? values[0] : 0));
    else if (values.length === 1) values = Array(size).fill(values[0]);
    if (array ? values.length % size === 0 : values.length === size) out.push({ name, type, count: values.length / size, values });
  }
  return out;
}

const BUILT_IN = new Set(['inverse', 'transpose', 'determinant', 'outerProduct', 'round', 'roundEven', 'trunc', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'modf', 'isnan', 'isinf', 'texture', 'textureLod', 'textureSize', 'texelFetch', 'textureProj', 'textureGrad', 'textureOffset', 'dFdx', 'dFdy', 'fwidth', 'matrixCompMult']);

/**
 * The shader to compile instead, or null if `code` needs no changes.
 *
 * Everything becomes GLSL ES 3.00, also the older GLSL ES 1.00 (#version 100):
 * WebGL can't link a program from two versions, and raylib's default shaders,
 * which stand in for the one that a game leaves out, are 3.00.
 */
export function translateGlsl(code, isFragment, attempt = 0) {
  const m = /^[ \t]*#[ \t]*version[ \t]+(\d+)[ \t]*(\w*)[^\n]*$/m.exec(code);
  if (m && m[2] === 'es') return null;

  // The version line becomes an empty one, and what's new goes above "#line 1":
  // errors keep their line numbers.
  let body = m ? code.slice(0, m.index) + code.slice(m.index + m[0].length) : code;
  let head = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
  for (const s of ['sampler2D', 'sampler3D', 'samplerCube', 'sampler2DArray', 'sampler2DShadow', 'samplerCubeShadow', 'isampler2D', 'usampler2D']) {
    if (new RegExp(`\\b${s}\\b`).test(body)) head += `precision highp ${s};\n`;
  }
  // What the older versions had as extensions is built in now. Names that start
  // with GL_ can't be defined, so `#ifdef GL_OES_…` asks for another one.
  for (const name of new Set(body.match(/\bGL_(?:OES|EXT|ARB)_\w+/g))) head += `#define MANTA_${name.slice(3)} 1\n`;
  // Functions that the older versions lacked, so shaders bring their own.
  const own = [...body.matchAll(/\b(?:float|int|bool|[ib]?vec[234]|mat[234](?:x[234])?)[ \t]+(\w+)[ \t]*\([^;{}()]*\)\s*\{/g)].map((x) => x[1]).filter((name) => BUILT_IN.has(name));
  for (const name of new Set(own)) body = body.replace(new RegExp(`\\b${name}\\b(?=[ \\t]*\\()`, 'g'), `manta_${name}`);
  body = body
    .replace(/\bGL_(?=(?:OES|EXT|ARB)_)/g, (s, at, all) => (/#[ \t]*extension[^\n]*$/.test(all.slice(all.lastIndexOf('\n', at) + 1, at)) ? s : 'MANTA_'))
    .replace(/^[ \t]*#[ \t]*extension[^\n]*/gm, '')
    // Uniforms and varyings can't have a location (or binding) in GLSL ES 3.00.
    .replace(/layout[ \t]*\([^)]*\)[ \t]*(?=(?:flat |smooth |noperspective )?uniform\b)/g, (s) => (/std140/.test(s) ? 'layout(std140) ' : ''))
    .replace(/\bnoperspective\b/g, '')
    .replace(/\btexture(?:2D|3D|Cube)(Lod|Proj|ProjLod|Grad)?(?:EXT|ARB)?(?=[ \t]*\()/g, 'texture$1')
    .replace(/\bgl_FragDepthEXT\b/g, 'gl_FragDepth');
  const inOut = isFragment ? /layout[ \t]*\([^)]*\)[ \t]*(?=(?:flat |smooth )?in\b)/g : /layout[ \t]*\([^)]*\)[ \t]*(?=(?:flat |smooth )?out\b)/g;
  body = body.replace(inOut, '');
  if (isFragment && /\bgl_FragColor\b/.test(body)) {
    head += 'out vec4 manta_FragColor;\n';
    body = body.replace(/\bgl_FragColor\b/g, 'manta_FragColor');
  }
  const targets = [...body.matchAll(/\bgl_FragData[ \t]*\[[ \t]*(\d+)/g)].map((x) => +x[1]);
  if (isFragment && targets.length) {
    head += `out vec4 manta_FragData[${Math.max(...targets) + 1}];\n`;
    body = body.replace(/\bgl_FragData\b/g, 'manta_FragData');
  }
  body = body.replace(/\bvarying\b/g, isFragment ? 'in' : 'out').replace(/\battribute\b/g, 'in');
  body = body.replace(UNIFORM_VALUE, '$1$2 $3$4;');
  if (attempt > 0) body = floatLiterals(body);
  return `${head}#line 1\n${body}`;
}

// ---------------------------------------------------------------------------
// Whole numbers to floats
//
// Desktop GLSL converts an int to a float where one is needed: 1/size.x,
// i*0.5, mix(a, b, 1). GLSL ES has no such conversions. So this reads the
// shader, works out the type of each expression, and writes the conversions
// into the code: 1.0/size.x, float(i)*0.5.

const FLOAT_ONLY = new Set('radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt floor trunc round roundEven ceil fract mod mix step smoothstep length distance dot cross normalize faceforward reflect refract dFdx dFdy fwidth'.split(' '));
const SAME_KIND = new Set(['abs', 'sign', 'min', 'max', 'clamp']);
const RETURNS = { length: 'float', distance: 'float', dot: 'float', cross: 'vec3', determinant: 'float', any: 'bool', all: 'bool', textureSize: 'ivec2', floatBitsToInt: 'int', floatBitsToUint: 'uint', intBitsToFloat: 'float', uintBitsToFloat: 'float', transpose: 0, inverse: 0, outerProduct: null };
const QUALIFIERS = new Set(['const', 'in', 'out', 'inout', 'uniform', 'flat', 'smooth', 'centroid', 'invariant', 'highp', 'mediump', 'lowp', 'precision', 'coherent', 'volatile', 'restrict', 'readonly', 'writeonly']);
const isTypeName = (s) => /^(?:void|bool|u?int|float|double|[iub]?vec[234]|mat[234](?:x[234])?|[iu]?sampler\w+)$/.test(s);
/** float, int, uint, bool or null, and how many: vec3 -> {base: 'float', n: 3} */
function shapeOf(type) {
  if (!type || type.endsWith(']')) return null;
  let m = /^(float|int|uint|bool)$/.exec(type);
  if (m) return { base: m[1], n: 1 };
  m = /^([iub]?)vec([234])$/.exec(type);
  if (m) return { base: { '': 'float', i: 'int', u: 'uint', b: 'bool' }[m[1]], n: +m[2] };
  m = /^mat([234])(?:x([234]))?$/.exec(type);
  if (m) return { base: 'float', n: 1, mat: [+m[1], +(m[2] || m[1])] };
  return null;
}
const vector = (base, n) => (n === 1 ? base : `${{ float: '', int: 'i', uint: 'u', bool: 'b' }[base]}vec${n}`);
const isInt = (type) => /^(?:u?int|[iu]vec[234])$/.test(type || '');
const isFloat = (type) => shapeOf(type)?.base === 'float';

function convertInts(src) {
  const tokens = [];
  const macros = new Map();
  const re = /[ \t\r\n]+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(#(?:[^\n\\]|\\[\s\S])*)|((?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?(?:lf|LF|[fF])?|\d+[eE][+-]?\d+[fF]?|0[xX][\da-fA-F]+[uU]?|\d+[uUfF]?)|([A-Za-z_]\w*)|(<<=|>>=|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||\^\^|[-+*/%&|^]=|[\s\S])/g;
  const scan = (text, offset, to) => {
    for (const m of text.matchAll(re)) {
      const at = offset + m.index;
      if (m[1]) {
        const d = /^#[ \t]*define[ \t]+(\w+)(\(?)([\s\S]*)$/.exec(m[1]);
        if (d) macros.set(d[1], d[2] ? null : d[3].replace(/\/\/.*$/, ''));
      } else if (m[2]) to.push({ kind: 'number', text: m[2], from: at, to: at + m[0].length });
      else if (m[3]) to.push({ kind: 'name', text: m[3], from: at, to: at + m[0].length });
      else if (m[4]) to.push({ kind: 'op', text: m[4], from: at, to: at + m[0].length });
    }
    return to;
  };
  scan(src, 0, tokens);

  const edits = [];
  const structs = new Map(); // name -> Map of field to type
  const functions = new Map(); // name -> [{ret, params}]
  let scopes = [new Map([
    ['gl_FragCoord', 'vec4'], ['gl_FragColor', 'vec4'], ['gl_Position', 'vec4'], ['gl_PointCoord', 'vec2'], ['gl_PointSize', 'float'], ['gl_FragDepth', 'float'],
    ['gl_VertexID', 'int'], ['gl_InstanceID', 'int'], ['gl_FrontFacing', 'bool'], ['manta_FragColor', 'vec4'], ['manta_FragData', 'vec4[]'],
  ])];
  let returns = 'void';
  let list = tokens;
  let i = 0;
  let silent = 0; // reading a macro: its code isn't here to edit

  const peek = (n = 0) => list[i + n]?.text;
  const fail = () => { throw new Error('syntax'); };
  const take = (text) => { if (text !== undefined && peek() !== text) fail(); return list[i++] || fail(); };
  const lookup = (name) => { for (let s = scopes.length - 1; s >= 0; s--) if (scopes[s].has(name)) return scopes[s].get(name); return undefined; };

  /** Makes a float of an expression, if it's an int. */
  const toFloat = (e) => {
    if (!isInt(e.type)) return e;
    const { n } = shapeOf(e.type);
    if (!silent) {
      if (e.literal) edits.push([e.to, '.0', 0, e.unsigned]);
      else edits.push([e.from, `${vector('float', n)}(`, -1], [e.to, ')', 1]);
    }
    return { ...e, literal: false, type: vector('float', n) };
  };
  const toMatch = (e, type) => (isFloat(type) && isInt(e.type) ? toFloat(e) : e);

  const typeName = () => {
    let type = take().text;
    while (peek() === '[') { let depth = 0; do { const x = take().text; if (x === '[') depth++; if (x === ']') depth--; } while (depth); type += '[]'; }
    return type;
  };
  const isType = (n = 0) => isTypeName(peek(n) || '') || structs.has(peek(n));

  const LEVELS = [['||'], ['^^'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  function binary(level) {
    if (level === LEVELS.length) return unary();
    let a = binary(level + 1);
    while (LEVELS[level].includes(peek())) {
      const op = take().text;
      let b = binary(level + 1);
      const whole = { from: a.from, to: b.to };
      if (/^(\+|-|\*|\/|==|!=|<|>|<=|>=)$/.test(op)) {
        if (isFloat(a.type)) b = toFloat(b);
        else if (isFloat(b.type)) a = toFloat(a);
      }
      if (/^([<>]=?|==|!=|&&|\|\||\^\^)$/.test(op)) a = { ...whole, type: 'bool' };
      else a = { ...whole, type: arithmetic(op, a.type, b.type) };
    }
    return a;
  }
  function arithmetic(op, a, b) {
    const x = shapeOf(a);
    const y = shapeOf(b);
    if (!x || !y) return null;
    if (op === '*' && x.mat && y.mat) return x.mat[1] === y.mat[0] || x.mat[0] === y.mat[1] ? (y.mat[0] === x.mat[1] ? `mat${x.mat[1]}` : `mat${y.mat[0]}`) : null;
    if (op === '*' && x.mat && y.n > 1) return vector('float', x.mat[1]);
    if (op === '*' && x.n > 1 && y.mat) return vector('float', y.mat[0]);
    if (x.mat) return a;
    if (y.mat) return b;
    return x.n >= y.n ? a : b;
  }
  function unary() {
    const from = list[i]?.from;
    if (/^(\+\+|--|\+|-|!|~)$/.test(peek() || '')) {
      const op = take().text;
      const e = unary();
      // -1 is a literal too: -1.0
      return { ...e, from, literal: e.literal && (op === '-' || op === '+'), type: op === '!' ? 'bool' : e.type };
    }
    return postfix();
  }
  function args(close = ')') {
    const out = [];
    if (peek() === 'void' && peek(1) === close) take();
    while (peek() !== close) { out.push(assignment()); if (peek() === ',') take(); else if (peek() !== close) fail(); }
    return out;
  }
  function call(name, from) {
    take('(');
    const list = args();
    const { to } = take(')');
    const done = (type) => ({ from, to, type });
    if (name.endsWith('[]')) { for (const a of list) toMatch(a, name.slice(0, -2)); return done(name); }
    if (structs.has(name)) { const fields = [...structs.get(name).values()]; list.forEach((a, n) => toMatch(a, fields[n])); return done(name); }
    if (isTypeName(name)) return done(name);
    const own = (functions.get(name) || []).filter((f) => f.params.length === list.length);
    if (own.length) {
      const kind = (t) => shapeOf(t)?.n;
      const best = own.find((f) => f.params.every((p, n) => p === list[n].type)) || own.find((f) => f.params.every((p, n) => !list[n].type || kind(p) === kind(list[n].type))) || own[0];
      list.forEach((a, n) => toMatch(a, best.params[n]));
      return done(best.ret);
    }
    if (FLOAT_ONLY.has(name) || (SAME_KIND.has(name) && list.some((a) => isFloat(a.type)))) {
      const all = list.map((a) => (a.type && shapeOf(a.type)?.base !== 'bool' ? toFloat(a) : a));
      if (name in RETURNS) return done(RETURNS[name]);
      return done(all.reduce((t, a) => ((shapeOf(a.type)?.n || 0) > (shapeOf(t)?.n || 0) ? a.type : t), all[0]?.type || null));
    }
    if (SAME_KIND.has(name)) return done(list[0]?.type || null);
    if (/^texture/.test(name) && name !== 'textureSize') { list.slice(1).forEach((a) => { if (!/Offset$/.test(name)) toFloat(a); }); return done(/Shadow/.test(list[0]?.type || '') ? 'float' : /^i/.test(list[0]?.type || '') ? 'ivec4' : /^u/.test(list[0]?.type || '') ? 'uvec4' : 'vec4'); }
    if (name === 'texelFetch') return done(/^i/.test(list[0]?.type || '') ? 'ivec4' : /^u/.test(list[0]?.type || '') ? 'uvec4' : 'vec4');
    if (/^(lessThan|greaterThan|equal|notEqual)/.test(name)) { if (list.some((a) => isFloat(a.type))) list.forEach(toFloat); return done(vector('bool', shapeOf(list[0]?.type)?.n || 2)); }
    if (name in RETURNS) return done(RETURNS[name] === 0 ? list[0]?.type : RETURNS[name]);
    return done(null);
  }
  function postfix() {
    const t = list[i] || fail();
    let e;
    if (t.kind === 'number') {
      take();
      const whole = /^(0[xX][\da-fA-F]+|\d+)[uU]?$/.test(t.text);
      const unsigned = /[uU]$/.test(t.text);
      e = { from: t.from, to: t.to, type: whole ? (unsigned ? 'uint' : 'int') : 'float', literal: whole && /^\d+$/.test(t.text) };
    } else if (t.text === '(') {
      take();
      const inner = expression();
      const { to } = take(')');
      e = { ...inner, from: t.from, to, literal: false };
    } else if (t.kind === 'name') {
      if (isType()) { const name = typeName(); e = peek() === '(' ? call(name, t.from) : fail(); } else {
        take();
        if (peek() === '(') e = call(t.text, t.from);
        else if (t.text === 'true' || t.text === 'false') e = { from: t.from, to: t.to, type: 'bool' };
        else {
          let type = lookup(t.text);
          if (type === undefined && macros.get(t.text)) type = macroType(t.text);
          e = { from: t.from, to: t.to, type: type || null };
        }
      }
    } else fail();
    for (;;) {
      if (peek() === '.') {
        take();
        const field = take();
        if (field.text === 'length' && peek() === '(') { take('('); e = { from: e.from, to: take(')').to, type: 'int' }; continue; }
        const shape = shapeOf(e.type);
        const type = structs.has(e.type) ? structs.get(e.type).get(field.text) || null : shape && shape.n > 1 ? vector(shape.base, field.text.length) : null;
        e = { from: e.from, to: field.to, type };
      } else if (peek() === '[') {
        take();
        expression();
        const { to } = take(']');
        const shape = shapeOf(e.type);
        const type = e.type?.endsWith('[]') ? e.type.slice(0, -2) : shape?.mat ? vector('float', shape.mat[1]) : shape?.n > 1 ? shape.base : null;
        e = { from: e.from, to, type };
      } else if (peek() === '++' || peek() === '--') e = { ...e, to: take().to, literal: false };
      else return e;
    }
  }
  function macroType(name) {
    const text = macros.get(name);
    macros.set(name, null); // one that uses itself
    const saved = [list, i];
    let type = null;
    silent++;
    try {
      list = scan(text, 0, []);
      i = 0;
      const e = expression();
      if (i === list.length) type = e.type;
    } catch { /* not an expression */ }
    silent--;
    [list, i] = saved;
    macros.set(name, text);
    scopes[0].set(name, type);
    return type;
  }
  function assignment() {
    let a = binary(0);
    if (peek() === '?') {
      take();
      let b = assignment();
      take(':');
      let c = assignment();
      if (isFloat(b.type)) c = toFloat(c);
      else if (isFloat(c.type)) b = toFloat(b);
      a = { from: a.from, to: c.to, type: b.type || c.type };
    }
    if (/^([-+*/%&|^]|<<|>>)?=$/.test(peek() || '')) {
      take();
      const b = toMatch(assignment(), a.type);
      return { from: a.from, to: b.to, type: a.type };
    }
    return a;
  }
  function expression() {
    let e = assignment();
    while (peek() === ',') { take(); const b = assignment(); e = { from: e.from, to: b.to, type: b.type }; }
    return e;
  }

  const layout = () => { while (peek() === 'layout' || QUALIFIERS.has(peek())) { if (take().text === 'layout') { while (take().text !== ')'); } } };
  /** The names after a type: a = 1, b[2]; */
  function declarators(type) {
    for (;;) {
      if (peek() === ';') break;
      const name = take().text;
      let own = type;
      while (peek() === '[') { take(); if (peek() !== ']') expression(); take(']'); own += '[]'; }
      if (peek() === '=') { take(); if (peek() === '{') { let d = 0; do { const x = take().text; if (x === '{') d++; if (x === '}') d--; } while (d); } else toMatch(assignment(), own); }
      scopes.at(-1).set(name, own);
      if (peek() === ',') take(); else break;
    }
    take(';');
  }
  function structBody() {
    const fields = new Map();
    take('{');
    while (peek() !== '}') {
      layout();
      const type = typeName();
      do { if (peek() === ',') take(); const name = take().text; let own = type; while (peek() === '[') { while (take().text !== ']'); own += '[]'; } fields.set(name, own); } while (peek() === ',');
      take(';');
    }
    take('}');
    return fields;
  }
  function statement() {
    const word = peek();
    if (word === '{') { block(); return; }
    if (word === ';') { take(); return; }
    if (word === 'if') { take(); take('('); expression(); take(')'); statement(); if (peek() === 'else') { take(); statement(); } return; }
    if (word === 'for') {
      take(); take('(');
      scopes.push(new Map());
      simple();
      if (peek() !== ';') expression();
      take(';');
      if (peek() !== ')') expression();
      take(')');
      statement();
      scopes.pop();
      return;
    }
    if (word === 'while') { take(); take('('); expression(); take(')'); statement(); return; }
    if (word === 'do') { take(); statement(); take('while'); take('('); expression(); take(')'); take(';'); return; }
    if (word === 'switch') { take(); take('('); expression(); take(')'); block(); return; }
    if (word === 'case') { take(); expression(); take(':'); return; }
    if (word === 'default') { take(); take(':'); return; }
    if (word === 'return') { take(); if (peek() !== ';') toMatch(expression(), returns); take(';'); return; }
    if (word === 'break' || word === 'continue' || word === 'discard') { take(); take(';'); return; }
    simple();
  }
  /** A declaration or an expression. */
  function simple() {
    if (peek() === ';') { take(); return; }
    layout();
    let n = 1;
    while (peek(n) === '[') { while (peek(n) !== ']' && peek(n) !== undefined) n++; n++; }
    if (isType() && list[i + n]?.kind === 'name') { declarators(typeName()); return; }
    expression();
    take(';');
  }
  function block() {
    take('{');
    scopes.push(new Map());
    while (peek() !== '}') statement();
    take('}');
    scopes.pop();
  }

  while (i < list.length) {
    if (peek() === ';') { take(); continue; }
    if (peek() === 'precision') { while (take().text !== ';'); continue; }
    layout();
    if (peek() === ';') continue;
    if (peek() === 'struct') {
      take();
      const name = take().text;
      structs.set(name, structBody());
      declarators(name);
      continue;
    }
    if (list[i + 1]?.text === '{') { // uniform Block { ... } name;
      take();
      const fields = structBody();
      if (peek() !== ';') { const name = take().text; structs.set(`block ${name}`, fields); scopes[0].set(name, `block ${name}`); while (peek() !== ';') take(); } else for (const [k, v] of fields) scopes[0].set(k, v);
      take(';');
      continue;
    }
    const type = typeName();
    if (peek(1) === '(') {
      const name = take().text;
      take('(');
      const params = [];
      const scope = new Map();
      while (peek() !== ')') {
        layout();
        let own = typeName();
        if (own === 'void') break;
        const p = list[i].kind === 'name' ? take().text : '';
        while (peek() === '[') { while (take().text !== ']'); own += '[]'; }
        params.push(own);
        scope.set(p, own);
        if (peek() === ',') take();
      }
      take(')');
      const same = functions.get(name) || [];
      if (!same.some((f) => f.params.join() === params.join())) functions.set(name, [...same, { ret: type, params }]);
      if (peek() === ';') { take(); continue; }
      returns = type;
      scopes = [scopes[0], scope];
      block();
      scopes = [scopes[0]];
    } else declarators(type);
  }

  // From the end, so that places stay right. At one place, what closes comes
  // before what opens.
  edits.sort((a, b) => b[0] - a[0] || a[2] - b[2]);
  let out = src;
  const order = new Map();
  for (const [at, text, side] of edits) { const e = order.get(at) || ['', '']; if (side >= 0) e[0] += text; else e[1] += text; order.set(at, e); }
  for (const [at, [closing, opening]] of [...order].sort((a, b) => b[0] - a[0])) out = out.slice(0, at) + closing + opening + out.slice(at);
  return out;
}

function floatLiterals(src) {
  try {
    return convertInts(src);
  } catch {
    // Code that this can't read (macros that make up syntax): at least the plain numbers.
    return src.replace(/(\bvec[234]\s*\(|[-+*/(,=]\s*)(\d+)(?=\s*[-+*/),;])(?![\w.])/g, '$1$2.0');
  }
}
