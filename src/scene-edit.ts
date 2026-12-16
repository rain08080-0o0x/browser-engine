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
    for (const component of clone.components) {
      if (component.type === 'followCamera') component.targetId = ids.get(component.targetId) ?? component.targetId;
      if (component.type !== 'script') continue;
      for (const value of Object.values(component.properties)) {
        if (typeof value === 'object' && !Array.isArray(value)) value.nodeId = ids.get(value.nodeId) ?? value.nodeId;
      }
    }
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

export type HierarchyDrop =
  | { kind: 'root' }
  | { kind: 'before' | 'inside' | 'after'; targetId: string };

function hierarchyDestination(scene: SceneData, id: string, drop: HierarchyDrop) {
  const node = scene.nodes.find(item => item.id === id);
  const target = drop.kind === 'root' ? undefined : scene.nodes.find(item => item.id === drop.targetId);
  if (!node || (drop.kind !== 'root' && !target)) return;
  const parentId = drop.kind === 'inside' ? target!.id : target?.parentId ?? null;
  if (target && subtree(scene, id).some(item => item.id === target.id)) return;
  if (parentId !== null && node.components.some(component => component.type === 'collider' || component.type === 'characterController')) return;
  return { node, target, parentId };
}

export function canMoveHierarchyNode(scene: SceneData, id: string, drop: HierarchyDrop): boolean {
  return hierarchyDestination(scene, id, drop) !== undefined;
}

export function moveHierarchyNode(scene: SceneData, id: string, drop: HierarchyDrop): boolean {
  const destination = hierarchyDestination(scene, id, drop);
  if (!destination) return false;
  const { node, target, parentId } = destination;
  const next = scene.nodes.filter(item => item.id !== id);
  const anchor = target ? next.indexOf(target) : -1;
  if (drop.kind === 'before' || drop.kind === 'after') {
    next.splice(anchor + Number(drop.kind === 'after'), 0, node);
  } else {
    const lastSibling = next.reduce((last, item, index) => item.parentId === parentId ? index : last, -1);
    next.splice(lastSibling >= 0 ? lastSibling + 1 : next.length, 0, node);
  }
  node.parentId = parentId;
  scene.nodes = next;
  return true;
}
