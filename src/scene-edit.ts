import type { SceneData, SceneNode } from './project';

export function subtree(scene: SceneData, root: string): SceneNode[] {
  const ids = new Set([root]);
  const children = new Map<string, string[]>();
  for (const node of scene.nodes) {
    if (node.parentId === null) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node.id);
    children.set(node.parentId, siblings);
  }
  const pending = [root];
  while (pending.length) {
    for (const id of children.get(pending.pop()!) ?? []) {
      if (ids.has(id)) continue;
      ids.add(id);
      pending.push(id);
    }
  }
  return scene.nodes.filter(node => ids.has(node.id));
}

export function duplicateSubtree(scene: SceneData, root: string): string {
  const originals = subtree(scene, root);
  const ids = new Map(originals.map(node => [node.id, crypto.randomUUID()]));
  for (const original of originals) {
    const clone = structuredClone(original);
    clone.id = ids.get(original.id)!;
    if (original.id === root) clone.name += ' のコピー';
    if (clone.parentId !== null) clone.parentId = ids.get(clone.parentId) ?? clone.parentId;
    scene.nodes.push(clone);
  }
  return ids.get(root)!;
}

export function addNode(scene: SceneData, kind: 'empty' | 'box' | 'ground' | 'camera' | 'light'): string {
  const names = { empty: '空オブジェクト', box: '箱', ground: '床', camera: 'カメラ', light: 'ライト' };
  const node: SceneNode = {
    id: crypto.randomUUID(),
    name: names[kind],
    parentId: null,
    transform: {
      position: kind === 'camera' ? [0, 6, -10] : [0, kind === 'box' ? 0.5 : 0, 0],
      rotation: kind === 'camera' ? [28, 0, 0] : [0, 0, 0],
      scale: [1, 1, 1],
    },
    components: [],
  };
  if (kind === 'box' || kind === 'ground') node.components.push({ type: 'mesh', primitive: kind });
  if (kind === 'camera' || kind === 'light') node.components.push({ type: kind });
  scene.nodes.push(node);
  return node.id;
}
