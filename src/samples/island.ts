import { parseProject, type AssetFiles } from '../project';
import source from './island/project.json';
import model from './island/crystal.glb?url';
import texture from './island/floor.png?url';
import sound from './island/collect.wav?url';

export async function loadIslandSample() {
  const project = parseProject(source);
  const urls: Record<string, string> = { 'crystal-model': model, 'floor-texture': texture, 'collect-sound': sound };
  const files: AssetFiles = Object.create(null);
  await Promise.all(project.assets.map(async asset => {
    const response = await fetch(urls[asset.id]);
    if (!response.ok) throw new Error(`サンプル素材を取得できません: ${asset.name}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== asset.size) throw new Error(`サンプル素材のサイズが一致しません: ${asset.name}`);
    files[asset.sha256] = bytes;
  }));
  return { project, files };
}
