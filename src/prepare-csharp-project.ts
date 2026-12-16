import { parseProject, type Project } from './project.ts';

function sourceScripts(project: Project) {
  return project.scenes.flatMap(scene => scene.nodes.flatMap(node => node.components
    .filter(component => component.type === 'script')
    .filter(script => script.language === 'csharp' && !script.assetId)
    .map(script => ({ scene, node, script }))));
}

const cache = new Map<string, string>();

export function needsCSharp(project: Project) {
  return sourceScripts(project).length > 0;
}

export async function prepareCSharpProject(project: Project, signal: AbortSignal,
  progress: (message: string, percent: number) => void, compile: (source: string) => string | Promise<string>) {
  const next = structuredClone(project);
  const scripts = sourceScripts(next);
  for (const [index, { scene, node, script }] of scripts.entries()) {
    signal.throwIfAborted();
    progress(`C#をコンパイル中 (${index + 1}/${scripts.length}) — ${node.name}`, 4 * index / scripts.length);
    const source = script.source;
    let compiled = cache.get(source);
    if (compiled === undefined) {
      try {
        compiled = await compile(source);
        if (compiled.length > 32_768) throw new Error('変換後のコードが上限（32,768文字）を超えています。');
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(`${scene.name} / ${node.name}\n${error instanceof Error ? error.message : String(error)}`);
      }
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(source, compiled);
    }
    script.language = 'javascript';
    script.source = compiled;
  }
  signal.throwIfAborted();
  return parseProject(next);
}
