import { prepareCppProject } from './prepare-cpp-project';
import type { AssetFiles, Project } from './project';
import CppCompilerWorker from './cpp-compiler-worker?worker';

type Result = { bytes: Uint8Array<ArrayBuffer> } | { error: string };

function compile(worker: Worker, source: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const baseUrl = new URL('compiler/', new URL(import.meta.env.BASE_URL, location.href)).href;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => finish(() => reject(new Error('C++のコンパイルが時間内に完了しませんでした。'))), 90_000);
    const aborted = () => finish(() => reject(signal.reason));
    function finish(result: () => void) {
      clearTimeout(timer);
      signal.removeEventListener('abort', aborted);
      worker.onmessage = null;
      worker.onerror = null;
      result();
    }
    signal.addEventListener('abort', aborted, { once: true });
    worker.onerror = () => finish(() => reject(new Error('C++コンパイラを起動できませんでした。')));
    worker.onmessage = ({ data }: MessageEvent<Result>) => finish(() => {
      if ('error' in data) reject(new Error(data.error));
      else resolve(data.bytes);
    });
    worker.postMessage({ source, baseUrl });
  });
}

export async function prepareCpp(project: Project, files: AssetFiles, signal: AbortSignal,
  progress: (message: string, percent: number) => void) {
  let worker: Worker | undefined;
  try {
    return await prepareCppProject(project, files, signal, progress,
      source => compile(worker ??= new CppCompilerWorker(), source, signal));
  } finally { worker?.terminate(); }
}
