import { signAndroidPackage } from './android-sign';
import { addProjectToTemplate } from './windows-zip';
import type { AssetFiles, Project } from './project';

const version = import.meta.env.VITE_WINDOWS_TEMPLATE_VERSION ?? 'development';

export async function exportAndroid(
  project: Project, files: AssetFiles, signal: AbortSignal, status: (message: string, percent: number) => void,
) {
  const url = new URL(`android/${version}/template.apk`, new URL(import.meta.env.BASE_URL, location.href));
  status('Androidテンプレートを取得中', 5);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('この配信先にAndroidテンプレートがありません。');
  const limit = 40 * 1024 * 1024;
  const length = Number(response.headers.get('Content-Length'));
  if (length > limit) throw new Error('Androidテンプレートの容量が不正です。');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Androidテンプレートを取得できませんでした。');
  const chunks: Blob[] = [];
  let loaded = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      loaded += value.byteLength;
      if (loaded > limit) throw new Error('Androidテンプレートの容量が不正です。');
      chunks.push(new Blob([new Uint8Array(value)]));
      if (length > 0) status('Androidテンプレートを取得中', 5 + 45 * Math.min(1, loaded / length));
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  status('ゲームデータを梱包中', 50);
  const apk = await addProjectToTemplate(new Blob(chunks), project, files, signal, 'assets/www/', true,
    fraction => status('ゲームデータを梱包中', 50 + 30 * fraction));
  status('端末でAPKに署名中', 80);
  return signAndroidPackage(apk, signal, fraction => status('端末でAPKに署名中', 80 + 17 * fraction));
}
