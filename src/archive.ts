import { Unzip, UnzipInflate, strFromU8, strToU8, zipSync } from 'fflate';
import { parseProject, serializeProject, type Asset, type AssetFiles, type Project } from './project.ts';

const MiB = 1024 * 1024;
const archiveLimit = 200 * MiB;
const expandedLimit = 300 * MiB;

async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function inspect(bytes: Uint8Array<ArrayBuffer>): Pick<Asset, 'kind' | 'mime'> {
  const matches = (signature: number[], offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte);
  if (matches([0, 97, 115, 109])) {
    if (bytes.length > 4 * MiB || !WebAssembly.validate(bytes)) throw new Error('有効な4 MiB以下のWasmを指定してください。');
    return { kind: 'wasm', mime: 'application/wasm' };
  }
  if (matches([0x67, 0x6c, 0x54, 0x46])) {
    if (bytes.length < 20) throw new Error('GLBのヘッダーが壊れています。');
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = header.getUint32(12, true);
    if (header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.length ||
        header.getUint32(16, true) !== 0x4e4f534a || length > bytes.length - 20) {
      throw new Error('GLBの形式が不正です。');
    }
    const metadata = JSON.parse(strFromU8(bytes.subarray(20, 20 + length)));
    const external = [...(metadata.buffers ?? []), ...(metadata.images ?? [])]
      .some(entry => typeof entry.uri === 'string');
    if (external || (metadata.extensionsUsed ?? []).some((extension: string) =>
      ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'].includes(extension))) {
      throw new Error('外部参照や追加デコーダーを含まないGLBを指定してください。');
    }
    return { kind: 'model', mime: 'model/gltf-binary' };
  }
  if (matches([137, 80, 78, 71, 13, 10, 26, 10])) return { kind: 'image', mime: 'image/png' };
  if (matches([255, 216, 255])) return { kind: 'image', mime: 'image/jpeg' };
  if (matches([82, 73, 70, 70]) && matches([87, 65, 86, 69], 8)) return { kind: 'audio', mime: 'audio/wav' };
  if (matches([79, 103, 103, 83])) return { kind: 'audio', mime: 'audio/ogg' };
  throw new Error('対応形式はGLB、PNG、JPEG、WAV、OGG、WASMです。');
}

export async function readAsset(file: File) {
  if (!file.size || file.size > 50 * MiB) throw new Error('素材1点の上限は50 MiBです。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const asset: Asset = {
    ...inspect(bytes), id: crypto.randomUUID(), name: file.name,
    size: bytes.length, sha256: await sha256(bytes),
  };
  return { asset, bytes };
}

export function archiveProject(project: Project, files: AssetFiles) {
  const entries: AssetFiles = { 'project.json': Uint8Array.from(strToU8(JSON.stringify(serializeProject(project), null, 2))) };
  for (const asset of project.assets) {
    const bytes = files[asset.sha256];
    if (!bytes || bytes.length !== asset.size) throw new Error(`素材が不足しています: ${asset.name}`);
    entries['assets/' + asset.sha256] = bytes;
  }
  const total = Object.values(entries).reduce((sum, entry) => sum + entry.length, 0);
  if (total > archiveLimit - MiB) throw new Error('ZIP出力の容量上限を超えています。');
  return Uint8Array.from(zipSync(entries, { level: 0 }));
}

export async function parseArchive(bytes: Uint8Array) {
  if (bytes.length > archiveLimit) throw new Error('ZIPの上限は200 MiBです。');
  const decoded: AssetFiles = Object.create(null);
  let count = 0;
  let total = 0;
  const seen = new Set<string>();
  const unzip = new Unzip(entry => {
    if (++count > 2000 || seen.has(entry.name) ||
        (entry.name !== 'project.json' && !/^assets\/[a-f0-9]{64}$/.test(entry.name))) {
      throw new Error('ZIPのファイル構成が不正です。');
    }
    seen.add(entry.name);
    const chunks: Uint8Array[] = [];
    let size = 0;
    entry.ondata = (error, chunk, final) => {
      if (error) throw error;
      size += chunk.length;
      total += chunk.length;
      if (size > (entry.name === 'project.json' ? 10 : 50) * MiB || total > expandedLimit) {
        throw new Error('ZIPの展開上限を超えています。');
      }
      chunks.push(chunk);
      if (final) {
        const data = new Uint8Array(size);
        let offset = 0;
        for (const part of chunks) { data.set(part, offset); offset += part.length; }
        decoded[entry.name] = data;
      }
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  for (let offset = 0; offset < bytes.length; offset += 16 * 1024) {
    unzip.push(bytes.subarray(offset, offset + 16 * 1024), offset + 16 * 1024 >= bytes.length);
  }
  if (!decoded['project.json']) throw new Error('project.jsonがありません。');
  const project = parseProject(JSON.parse(strFromU8(decoded['project.json'])));
  const files: AssetFiles = Object.create(null);
  for (const asset of project.assets) {
    const data = decoded['assets/' + asset.sha256];
    if (!data || data.length !== asset.size || await sha256(data) !== asset.sha256 ||
        inspect(data).mime !== asset.mime || inspect(data).kind !== asset.kind) {
      throw new Error(`素材の内容が一致しません: ${asset.name}`);
    }
    files[asset.sha256] = data;
  }
  return { project, files };
}
