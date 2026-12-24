// Desktop GLSL to GLSL ES, so that shaders written for desktop raylib
// (#version 330) compile in WebGL 2. The two languages are close: the
// version line, precision, a few qualifiers, and GLSL ES never turns a whole
// number into a float by itself.
//
// This file is part of the engine (build.py wraps it) and of the tests.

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
  if (attempt > 0) body = floatLiterals(body);
  return `${head}#line 1\n${body}`;
}

/**
 * Whole numbers become floats (2 -> 2.0), as desktop GLSL would convert them,
 * except where a whole number is what's meant: array indexes and sizes,
 * statements that declare or use an int, layout qualifiers, bit operations.
 */
function floatLiterals(src) {
  const ints = new Set(['textureLod', 'texelFetch', 'textureSize']);
  for (const m of src.matchAll(/\b(?:int|uint|ivec[234]|uvec[234])\s+([A-Za-z_]\w*(?:\s*(?:=[^,;)]*)?,\s*[A-Za-z_]\w*)*)/g)) {
    for (const name of m[1].matchAll(/[A-Za-z_]\w*/g)) ints.add(name[0]);
  }
  for (const m of src.matchAll(/#[ \t]*define[ \t]+([A-Za-z_]\w*)[ \t]+\d+[ \t]*(?:\/\/.*)?$/gm)) ints.add(m[1]);

  const convert = (s) => s.replace(/(?<![\w.])(\d+)(?![\w.])/g, '$1.0');
  // One statement at a time, leaving comments, directives and [indexes] alone.
  return src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|^[ \t]*#[^\n]*|layout\s*\([^)]*\)|\bfor\s*\([^)]*\)|[^;{}/#]+|[\s\S]/gm, (part) => {
    if (/^\s*(\/\/|\/\*|#|layout|for\b)/.test(part) || !/\d/.test(part)) return part;
    if (/\b(?:int|uint|ivec[234]|uvec[234]|switch|case)\b|<<|>>|%|(?<!&)&(?!&)|(?<!\|)\|(?!\|)/.test(part)) return part;
    // An int variable in the statement: only change the arguments of vec
    // constructors and functions that take floats.
    const usesInt = [...part.matchAll(/[A-Za-z_]\w*/g)].some((m) => ints.has(m[0]));
    const pieces = part.split(/(\[[^\]]*\])/);
    return pieces.map((p) => {
      if (p.startsWith('[')) return p;
      if (!usesInt) return convert(p);
      return p.replace(/\b(vec[234]|pow|mod|min|max|clamp|mix|step|smoothstep|float)\s*\(([^()]*)\)/g, (all, fn, args) => `${fn}(${args.split(',').map((a) => ([...a.matchAll(/[A-Za-z_]\w*/g)].some((m) => ints.has(m[0])) ? a : convert(a))).join(',')})`);
    }).join('');
  });
}
