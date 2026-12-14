import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { AssetFiles, Project } from './project';

const centralSignature = 0x02014b50;
const endSignature = 0x06054b50;

export async function directoryOf(zip: Blob) {
  const tailStart = Math.max(0, zip.size - 65_557);
  const tail = new DataView(await zip.slice(tailStart).arrayBuffer());
  for (let offset = tail.byteLength - 22; offset >= 0; offset--) {
    if (tail.getUint32(offset, true) !== endSignature ||
        offset + 22 + tail.getUint16(offset + 20, true) !== tail.byteLength) continue;
    const count = tail.getUint16(offset + 10, true);
    const size = tail.getUint32(offset + 12, true);
    const start = tail.getUint32(offset + 16, true);
    if (tail.getUint16(offset + 4, true) || tail.getUint16(offset + 6, true) ||
        tail.getUint16(offset + 8, true) !== count || count === 0xffff ||
        start + size !== tailStart + offset || size > 8 * 1024 * 1024) break;
    return { count, start, size };
  }
  throw new Error('テンプレートのZIP形式が不正です。');
}

async function zipGameEntries(entries: AssetFiles, signal: AbortSignal | undefined, deflate: boolean, progress?: (fraction: number) => void) {
  const chunks: Blob[] = [];
  const zipper = new Zip((error, chunk) => {
    if (error) throw error;
    if (chunk.length) chunks.push(new Blob([chunk]));
  });
  const total = Object.values(entries).reduce((sum, bytes) => sum + bytes.length, 0);
  let processed = 0;
  const blockSize = 4 * 1024 * 1024;
  try {
    for (const [name, bytes] of Object.entries(entries)) {
      const entry = deflate ? new ZipDeflate(name, { level: 0 }) : new ZipPassThrough(name);
      zipper.add(entry);
      if (!bytes.length) entry.push(bytes, true);
      for (let offset = 0; offset < bytes.length; offset += blockSize) {
        signal?.throwIfAborted();
        const end = Math.min(bytes.length, offset + blockSize);
        entry.push(bytes.subarray(offset, end), end === bytes.length);
        processed += end - offset;
        progress?.(processed / total);
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
    signal?.throwIfAborted();
    zipper.end();
    return new Blob(chunks);
  } catch (error) {
    zipper.terminate();
    throw error;
  }
}

export async function addProjectToTemplate(template: Blob, project: Project, files: AssetFiles, signal?: AbortSignal, prefix = 'runtime/resources/app/dist/', deflate = false, progress?: (fraction: number) => void) {
  const entries: AssetFiles = {
    [prefix + 'game.json']: new TextEncoder().encode(JSON.stringify(project)),
  };
  for (const asset of project.assets) {
    const bytes = files[asset.sha256];
    if (!bytes || bytes.length !== asset.size) throw new Error(`素材が不足しています: ${asset.name}`);
    entries[prefix + 'assets/' + asset.sha256] = bytes;
  }
  const additional = await zipGameEntries(entries, signal, deflate, progress);
  const base = await directoryOf(template);
  const extra = await directoryOf(additional);
  const mergedCount = base.count + extra.count;
  const mergedOffset = base.start + extra.start;
  const mergedSize = base.size + extra.size;
  if (mergedCount >= 0xffff || mergedOffset + mergedSize >= 0xffff_ffff) throw new Error('ZIPの上限を超えました。');
  const directory = await additional.slice(extra.start, extra.start + extra.size).arrayBuffer();
  const view = new DataView(directory);
  let cursor = 0;
  for (let entry = 0; entry < extra.count; entry++) {
    if (cursor + 46 > directory.byteLength || view.getUint32(cursor, true) !== centralSignature) {
      throw new Error('ゲームファイルのZIP生成に失敗しました。');
    }
    view.setUint32(cursor + 42, view.getUint32(cursor + 42, true) + base.start, true);
    cursor += 46 + view.getUint16(cursor + 28, true) + view.getUint16(cursor + 30, true) +
      view.getUint16(cursor + 32, true);
  }
  if (cursor !== directory.byteLength) throw new Error('ゲームファイルのZIP生成に失敗しました。');
  const ending = new ArrayBuffer(22);
  const eocd = new DataView(ending);
  eocd.setUint32(0, endSignature, true);
  eocd.setUint16(8, mergedCount, true);
  eocd.setUint16(10, mergedCount, true);
  eocd.setUint32(12, mergedSize, true);
  eocd.setUint32(16, mergedOffset, true);
  return new Blob([
    template.slice(0, base.start), additional.slice(0, extra.start),
    template.slice(base.start, base.start + base.size), directory, ending,
  ], { type: 'application/zip' });
}
