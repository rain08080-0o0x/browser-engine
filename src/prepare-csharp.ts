import { prepareCSharpProject } from './prepare-csharp-project';
import type { Project } from './project';
import CSharpCompilerWorker from './csharp-compiler-worker?worker';

type Result = { result: string } | { error: string };

export async function prepareCSharp(project: Project, signal: AbortSignal,
  progress: (message: string, percent: number) => void) {
  const baseUrl = new URL('compiler/', new URL(import.meta.env.BASE_URL, location.href)).href;
  let worker: Worker | undefined;
  try {
    return await prepareCSharpProject(project, signal, progress, source => new Promise<string>((resolve, reject) => {
      signal.throwIfAborted();
      const active = worker ??= new CSharpCompilerWorker();
      const timer = setTimeout(() => finish(() => reject(new Error('C#のコンパイルがタイムアウトしました。'))), 45_000);
      const aborted = () => finish(() => reject(signal.reason));
      function finish(result: () => void) {
        clearTimeout(timer);
        signal.removeEventListener('abort', aborted);
        active.onmessage = null;
        active.onerror = null;
        result();
      }
      signal.addEventListener('abort', aborted, { once: true });
      active.onerror = () => finish(() => reject(new Error('C#コンパイラを起動できませんでした。')));
      active.onmessage = ({ data }: MessageEvent<Result>) => finish(() => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.result);
      });
      active.postMessage({ source, baseUrl });
    }));
  } finally { worker?.terminate(); }
}
