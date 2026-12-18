export type SaveCommand =
  | { type: 'saveData'; id: string; value: string }
  | { type: 'loadData'; id: string }
  | { type: 'deleteData'; id: string };
export type SaveResult = {
  status: 'saved' | 'loaded' | 'missing' | 'deleted' | 'error';
  value: string;
};

const maximumSize = 32 * 1024;
const maximumSlotSize = 4096;

export async function accessGameSave(projectKey: string, command: SaveCommand): Promise<SaveResult> {
  const opened = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('browser-engine-game-saves', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('profiles');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<SaveResult>((resolve, reject) => {
      const reading = command.type === 'loadData';
      const transaction = opened.transaction('profiles', reading ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('profiles');
      const request = store.get(projectKey);
      let result: SaveResult = { status: 'error', value: '' };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new Error('ゲームデータを保存できませんでした。'));
      request.onsuccess = () => {
        const saved = new Map<string, string>(request.result ?? []);
        if (command.type === 'loadData') {
          result = saved.has(command.id) ? { status: 'loaded', value: saved.get(command.id)! } : { status: 'missing', value: '' };
          return;
        }
        if (command.type === 'deleteData') {
          saved.delete(command.id);
          if (saved.size) store.put([...saved], projectKey);
          else store.delete(projectKey);
          result = { status: 'deleted', value: '' };
          return;
        }
        const encoder = new TextEncoder();
        if (encoder.encode(command.value).length > maximumSlotSize) return;
        saved.set(command.id, command.value);
        const content = [...saved];
        if (saved.size > 32 || encoder.encode(JSON.stringify(content)).length > maximumSize) return;
        store.put(content, projectKey);
        result = { status: 'saved', value: '' };
      };
    });
  } finally { opened.close(); }
}
