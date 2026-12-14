import { parseProject, serializeProject, type AssetFiles, type Project } from './project';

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
      const store = db.transaction('workspaces').objectStore('workspaces');
      const request = store.get(key);
      function decode(value: unknown): Entry | undefined {
        const entry = value as Entry | undefined;
        if (!entry) return undefined;
        const project = parseProject(entry.project);
        if (project.assets.some(asset => entry.files?.[asset.sha256]?.length !== asset.size)) {
          throw new Error('保存済みの素材が不足しています。');
        }
        return { project, files: entry.files };
      }
      request.onsuccess = () => {
        try { resolve(decode(request.result)); }
        catch (error) {
          const previous = store.get('previous');
          previous.onsuccess = () => {
            try {
              const fallback = decode(previous.result);
              if (fallback) resolve(fallback);
              else reject(error);
            } catch (fallbackError) { reject(fallbackError); }
          };
          previous.onerror = () => reject(previous.error);
        }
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
        store.put({ ...entry, project: serializeProject(entry.project) }, key);
      };
    });
  } finally { db.close(); }
}
