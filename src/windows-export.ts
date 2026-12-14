import { z } from 'zod';
import { addProjectToTemplate } from './windows-zip';
import type { AssetFiles, Project } from './project';

const MiB = 1024 * 1024;
const manifestSchema = z.object({
  format: z.literal(1),
  target: z.literal('win-x64'),
  size: z.number().int().positive().max(350 * MiB),
  parts: z.array(z.object({
    size: z.number().int().positive().max(16 * MiB),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })).min(1).max(22),
});
const version = import.meta.env.VITE_WINDOWS_TEMPLATE_VERSION ?? 'development';

export async function exportWindows(
  project: Project, files: AssetFiles, signal: AbortSignal, status: (message: string, percent: number) => void,
) {
  const base = new URL(`windows/${version}/`, new URL(import.meta.env.BASE_URL, location.href));
  status('Windowsテンプレートを確認中', 3);
  const response = await fetch(new URL('manifest.json', base), { signal });
  if (!response.ok) throw new Error('この配信先にWindowsテンプレートがありません。');
  const manifest = manifestSchema.parse(await response.json());
  if (manifest.size !== manifest.parts.reduce((sum, part) => sum + part.size, 0)) {
    throw new Error('Windowsテンプレートの容量が一致しません。');
  }
  const chunks: Blob[] = [];
  let loaded = 0;
  for (const [index, part] of manifest.parts.entries()) {
    status('実行環境を取得・照合中', 5 + 75 * loaded / manifest.size);
    const chunk = await fetch(new URL(`part-${index}.bin`, base), { signal });
    if (!chunk.ok) throw new Error(`実行環境を取得できませんでした (${chunk.status})。`);
    const bytes = await chunk.arrayBuffer();
    if (bytes.byteLength !== part.size) throw new Error('実行環境のサイズが一致しません。');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== part.sha256) throw new Error('実行環境のチェックサムが一致しません。');
    chunks.push(new Blob([bytes]));
    loaded += part.size;
  }
  signal.throwIfAborted();
  status('ゲームデータを梱包中', 80);
  const result = await addProjectToTemplate(new Blob(chunks), project, files, signal, undefined, false,
    fraction => status('ゲームデータを梱包中', 80 + 18 * fraction));
  signal.throwIfAborted();
  return result;
}
