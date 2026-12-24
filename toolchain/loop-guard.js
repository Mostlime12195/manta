// Puts a call to __manta_loop() at the start of every loop in a compiled
// game, so that a loop that never ends can't freeze the page (engine/manta.c
// has the other side). It works on the linked WebAssembly, after clang has
// optimized the loops, so it doesn't get in the way of that.
//
// Only the code section changes. The offsets in a crash's stack trace then
// don't match the debug information anymore: `original` maps them back.

const LOOP = 0x03;

function reader(bytes) {
  let at = 0;
  return {
    get at() { return at; },
    set at(v) { at = v; },
    u32() {
      let value = 0;
      let shift = 0;
      for (;;) {
        const b = bytes[at++];
        value |= (b & 127) << shift;
        if (b < 128) return value >>> 0;
        shift += 7;
      }
    },
    /** Skips a LEB128 number of any size. */
    skip() { while (bytes[at++] & 128); },
  };
}

function leb(value) {
  const out = [];
  do {
    out.push((value & 127) | (value > 127 ? 128 : 0));
    value >>>= 7;
  } while (value);
  return out;
}

/** Moves r past an instruction's immediates. Throws for an instruction it doesn't know. */
function skipImmediates(op, r) {
  if (op >= 0x45 && op <= 0xc4) return; // numeric
  switch (op) {
    case 0x00: case 0x01: case 0x05: case 0x0b: case 0x0f: case 0x19: case 0x1a: case 0x1b: case 0xd1: case 0x0a: return;
    case 0x02: case 0x03: case 0x04: case 0x06: r.skip(); return; // block, loop, if, try: a block type
    case 0x07: case 0x08: case 0x09: case 0x0c: case 0x0d: case 0x10: case 0x12: case 0x18: r.skip(); return; // catch, throw, rethrow, br, br_if, call, return_call, delegate
    case 0x0e: { for (let n = r.u32() + 1; n > 0; n--) r.skip(); return; } // br_table
    case 0x11: case 0x13: r.skip(); r.skip(); return; // call_indirect
    case 0x1c: { for (let n = r.u32(); n > 0; n--) r.skip(); return; } // select with types
    case 0x1f: { // try_table
      r.skip();
      for (let n = r.u32(); n > 0; n--) { const kind = r.u32(); if (kind < 2) r.skip(); r.skip(); }
      return;
    }
    case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: r.skip(); return; // local, global, table
    case 0x3f: case 0x40: r.skip(); return; // memory.size, memory.grow
    case 0x41: case 0x42: r.skip(); return; // i32.const, i64.const
    case 0x43: r.at += 4; return;
    case 0x44: r.at += 8; return;
    case 0xd0: case 0xd2: r.skip(); return; // ref.null, ref.func
    case 0xfc: {
      const sub = r.u32();
      if (sub <= 7) return; // saturating conversions
      if (sub === 8 || sub === 10 || sub === 12 || sub === 14) { r.skip(); r.skip(); return; }
      r.skip();
      return;
    }
    case 0xfd: {
      const sub = r.u32();
      if (sub <= 11 || sub === 92 || sub === 93) { memarg(r); return; }
      if (sub === 12 || sub === 13) { r.at += 16; return; }
      if (sub >= 21 && sub <= 34) { r.at += 1; return; }
      if (sub >= 84 && sub <= 91) { memarg(r); r.at += 1; return; }
      return;
    }
    case 0xfe: { const sub = r.u32(); if (sub === 3) r.at += 1; else memarg(r); return; }
    default:
      if (op >= 0x28 && op <= 0x3e) { memarg(r); return; }
      throw new Error(`Unknown WebAssembly instruction 0x${op.toString(16)}`);
  }
}

function memarg(r) {
  if (r.u32() & 64) r.skip(); // a memory index
  r.skip();
}

/** The index of an exported function. */
function exportedFunction(bytes, sections, name) {
  const s = sections.find((x) => x.id === 7);
  if (!s) return -1;
  const r = reader(bytes);
  r.at = s.start;
  for (let n = r.u32(); n > 0; n--) {
    const size = r.u32();
    const text = new TextDecoder().decode(bytes.subarray(r.at, r.at + size));
    r.at += size;
    const kind = bytes[r.at++];
    const index = r.u32();
    if (kind === 0 && text === name) return index;
  }
  return -1;
}

/**
 * Returns {wasm, original}: the module with the calls, and a function from an
 * offset in it to the offset in `bytes`.
 */
export function guardLoops(bytes) {
  const same = { wasm: bytes, original: (offset) => offset };
  const sections = [];
  const r = reader(bytes);
  r.at = 8;
  while (r.at < bytes.length) {
    const header = r.at;
    const id = bytes[r.at++];
    const size = r.u32();
    sections.push({ id, header, start: r.at, end: r.at + size });
    r.at += size;
  }
  const guard = exportedFunction(bytes, sections, '__manta_loop');
  const code = sections.find((s) => s.id === 10);
  if (guard < 0 || !code) return same;
  let imported = 0;
  const imports = sections.find((s) => s.id === 2);
  if (imports) {
    r.at = imports.start;
    for (let n = r.u32(); n > 0; n--) {
      for (let i = 0; i < 2; i++) { const length = r.u32(); r.at += length; }
      const kind = bytes[r.at++];
      if (kind === 0) { imported++; r.skip(); }
      else if (kind === 1) { r.at++; const flags = r.u32(); r.skip(); if (flags & 1) r.skip(); }
      else if (kind === 2) { const flags = r.u32(); r.skip(); if (flags & 1) r.skip(); }
      else if (kind === 3) r.at += 2;
      else if (kind === 4) { r.at++; r.skip(); }
      else throw new Error('Unknown WebAssembly import');
    }
  }
  const call = Uint8Array.from([0x10, ...leb(guard)]);

  // The new code section: parts of the old one with calls in between.
  const parts = []; // Uint8Arrays
  const moves = []; // [offset in the new code section's content, offset in bytes]
  let length = 0;
  const push = (part, from) => {
    if (from !== undefined) moves.push([length, from]);
    parts.push(part);
    length += part.length;
  };
  r.at = code.start;
  const count = r.u32();
  push(bytes.subarray(code.start, r.at), code.start);
  for (let f = 0; f < count; f++) {
    const size = r.u32();
    const start = r.at;
    const end = start + size;
    const spots = [];
    if (imported + f !== guard) {
      for (let n = r.u32(); n > 0; n--) { r.skip(); r.at++; } // locals
      while (r.at < end) {
        const op = bytes[r.at++];
        skipImmediates(op, r);
        if (op === LOOP) spots.push(r.at);
      }
    }
    push(Uint8Array.from(leb(size + spots.length * call.length)));
    let from = start;
    for (const spot of spots) {
      push(bytes.subarray(from, spot), from);
      push(call);
      from = spot;
    }
    push(bytes.subarray(from, end), from);
    r.at = end;
  }

  const sizeBytes = Uint8Array.from([10, ...leb(length)]);
  const wasm = new Uint8Array(code.header + sizeBytes.length + length + (bytes.length - code.end));
  wasm.set(bytes.subarray(0, code.header));
  wasm.set(sizeBytes, code.header);
  const base = code.header + sizeBytes.length;
  let at = base;
  for (const part of parts) { wasm.set(part, at); at += part.length; }
  wasm.set(bytes.subarray(code.end), at);
  return {
    wasm,
    original(offset) {
      let lo = 0;
      let hi = moves.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (moves[mid][0] <= offset - base) lo = mid;
        else hi = mid - 1;
      }
      return moves[lo][1] + (offset - base - moves[lo][0]);
    },
  };
}
