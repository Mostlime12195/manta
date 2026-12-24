// Reads the packs that build.py writes: {path: bytes} in one gzipped file.

/** Fetches a gzipped file, unpacked. onProgress(bytes) gets the size of each part that arrives. */
export async function fetchGzip(url, { onProgress, headers } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} could not be downloaded (${res.status}).`);
  // Some servers send .gz files with Content-Encoding: gzip, and the browser
  // has unpacked them already: look at the first bytes.
  const reader = res.body.getReader();
  let first = await reader.read();
  const zipped = !first.done && first.value[0] === 0x1f && first.value[1] === 0x8b;
  const body = new ReadableStream({
    async pull(controller) {
      const { done, value } = first || (await reader.read());
      first = null;
      if (done) { controller.close(); return; }
      onProgress?.(value.length);
      controller.enqueue(value);
    },
    cancel: () => reader.cancel(),
  });
  return new Response(zipped ? body.pipeThrough(new DecompressionStream('gzip')) : body, { headers });
}

/** A pack's files: Map of path to Uint8Array. */
export function readPack(buffer) {
  const size = new DataView(buffer).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const files = new Map();
  let at = 4 + size;
  for (const [path, length] of index) {
    files.set(path, new Uint8Array(buffer, at, length));
    at += length;
  }
  return files;
}
