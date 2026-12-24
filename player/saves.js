// The files that a game wrote, kept in the browser for its next run.
// One IndexedDB record for each file, with the key [game, path]. null as the
// data: the game deleted a file that came with it.

const NAME = 'manta-saves';

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const range = (key) => IDBKeyRange.bound([key, ''], [key, '\uffff']);

/** Without storage (a private window, a sandboxed frame) the game still runs, and forgets. */
export async function openSaves(key) {
  const nothing = { all: async () => new Map(), set() {}, clear: async () => {} };
  if (!key) return nothing;
  let db;
  try { db = await open(); } catch { return nothing; }
  const store = (mode) => db.transaction('files', mode).objectStore('files');
  return {
    async all() {
      const s = store('readonly');
      const [keys, values] = await Promise.all([done(s.getAllKeys(range(key))), done(s.getAll(range(key)))]);
      return new Map(keys.map(([, path], i) => [path, values[i]]));
    },
    set(path, data) { store('readwrite').put(data, [key, path]); },
    clear: () => done(store('readwrite').delete(range(key))),
  };
}
