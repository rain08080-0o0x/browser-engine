import { readAsset } from './archive.ts';
import { parseProject, type AssetFiles, type Project } from './project.ts';

const cache = new Map<string, Awaited<ReturnType<typeof readAsset>>>();

export function needsCpp(project: Project) {
  return project.scenes.some(scene => scene.nodes.some(node => node.components.some(component =>
    component.type === 'script' && component.language === 'cpp' && !component.assetId)));
}

export async function prepareCppProject(project: Project, files: AssetFiles, signal: AbortSignal,
  progress: (message: string, percent: number) => void,
  compile: (source: string) => Promise<Uint8Array<ArrayBuffer>>) {
  const next = structuredClone(project);
  const scripts = next.scenes.flatMap(scene => scene.nodes.flatMap(node => node.components
    .filter(component => component.type === 'script')
    .filter(script => script.language === 'cpp' && !script.assetId)
    .map(script => ({ scene, node, script }))));
  const output = { ...files };
  for (const [index, { scene, node, script }] of scripts.entries()) {
    signal.throwIfAborted();
    progress(`C++をコンパイル中 (${index + 1}/${scripts.length}) — ${node.name}`, 4 * index / scripts.length);
    let compiled = cache.get(script.source);
    if (!compiled) {
      try {
        const bytes = await compile(script.source);
        compiled = await readAsset(new File([bytes], 'Script.wasm'));
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(`${scene.name} / ${node.name}\n${error instanceof Error ? error.message : String(error)}`);
      }
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(script.source, compiled);
    }
    const asset = next.assets.find(entry => entry.sha256 === compiled.asset.sha256);
    script.assetId = asset?.id ?? compiled.asset.id;
    if (!asset) next.assets.push(compiled.asset);
    output[compiled.asset.sha256] = compiled.bytes;
  }
  signal.throwIfAborted();
  return { project: parseProject(next), files: output };
}
