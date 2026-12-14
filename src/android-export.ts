import { signAndroidPackage } from './android-sign';
import { addProjectToTemplate } from './windows-zip';
import type { AssetFiles, Project } from './project';

const version = import.meta.env.VITE_WINDOWS_TEMPLATE_VERSION ?? 'development';

export async function exportAndroid(
  project: Project, files: AssetFiles, signal: AbortSignal, status: (message: string) => void,
) {
  const url = new URL(`android/${version}/template.apk`, new URL(import.meta.env.BASE_URL, location.href));
  status('Androidテンプレートを取得中');
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('この配信先にAndroidテンプレートがありません。');
  const template = await response.blob();
  if (template.size > 40 * 1024 * 1024) throw new Error('Androidテンプレートの容量が不正です。');
  status('ゲームデータを梱包中');
  const apk = await addProjectToTemplate(template, project, files, signal, 'assets/www/', true);
  status('端末でAPKに署名中');
  return signAndroidPackage(apk, signal);
}
