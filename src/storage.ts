import { parseProject, type AssetFiles, type Project } from './project';

const key = 'active';
type Entry = { project: Project; files: AssetFiles };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('browser-engine', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspaces');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function restoreWorkspace(): Promise<Entry | undefined> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('workspaces').objectStore('workspaces').get(key);
      request.onsuccess = () => {
        try {
          const entry = request.result as Entry | undefined;
          resolve(entry && { project: parseProject(entry.project), files: entry.files });
        } catch (error) { reject(error); }
      };
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveWorkspace(entry: Entry) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('workspaces', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const store = tx.objectStore('workspaces');
      const previous = store.get(key);
      previous.onsuccess = () => {
        if (previous.result) store.put(previous.result, 'previous');
        store.put(entry, key);
      };
    });
  } finally { db.close(); }
}
