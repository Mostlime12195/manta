// Projects in the browser's database (IndexedDB).
//   projects: {id, name, created, modified, from}
//   files:    key [project, path], a string or bytes

let opening = null;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('manta', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('projects', { keyPath: 'id' });
      r.result.createObjectStore('files');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return opening;
}

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const range = (id) => IDBKeyRange.bound([id, ''], [id, '\uffff']);

async function transaction(stores, mode, work) {
  const tx = (await open()).transaction(stores, mode);
  const finished = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error); });
  const result = await work(tx);
  if (mode === 'readwrite') await finished;
  return result;
}

export async function listProjects() {
  const list = await transaction(['projects'], 'readonly', (tx) => done(tx.objectStore('projects').getAll()));
  return list.sort((a, b) => b.modified - a.modified);
}

export const getProject = (id) => transaction(['projects'], 'readonly', (tx) => done(tx.objectStore('projects').get(id)));

export function readFiles(id) {
  return transaction(['files'], 'readonly', async (tx) => {
    const s = tx.objectStore('files');
    const [keys, values] = await Promise.all([done(s.getAllKeys(range(id))), done(s.getAll(range(id)))]);
    return new Map(keys.map(([, path], i) => [path, values[i]]));
  });
}

/** Saves a project's record and some of its files. changes: Map of path to data, or null for a deleted file. */
export function saveProject(project, changes = new Map(), { replace = false } = {}) {
  return transaction(['projects', 'files'], 'readwrite', (tx) => {
    tx.objectStore('projects').put({ ...project });
    const files = tx.objectStore('files');
    if (replace) files.delete(range(project.id));
    for (const [path, data] of changes) {
      if (data === null) files.delete([project.id, path]);
      else files.put(data, [project.id, path]);
    }
  });
}

export async function deleteProject(id) {
  await transaction(['projects', 'files'], 'readwrite', (tx) => {
    tx.objectStore('projects').delete(id);
    tx.objectStore('files').delete(range(id));
  });
  await clearSaves(id);
}

/** The files that a game wrote, for its next run. null: it deleted a file that came with it. */
function savesDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('manta-saves', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function listSaves(id) {
  const db = await savesDb();
  const s = db.transaction('files', 'readonly').objectStore('files');
  const [keys, values] = await Promise.all([done(s.getAllKeys(range(id))), done(s.getAll(range(id)))]);
  db.close();
  return new Map(keys.map(([, path], i) => [path, values[i]]));
}
export async function putSave(id, path, data) {
  const db = await savesDb();
  await done(db.transaction('files', 'readwrite').objectStore('files').put(data, [id, path]));
  db.close();
}
export async function clearSaves(id) {
  const db = await savesDb();
  await done(db.transaction('files', 'readwrite').objectStore('files').delete(range(id)));
  db.close();
}
