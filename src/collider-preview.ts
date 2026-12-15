import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { resolveColliderSize, type SceneNode } from './project';

export type ColliderPreviewMode = 'off' | 'selected' | 'all';

const corners = [
  [-.5, -.5, -.5], [.5, -.5, -.5], [.5, .5, -.5], [-.5, .5, -.5],
  [-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5],
].map(point => Vector3.FromArray(point));
const lines = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
].map(([a, b]) => [corners[a], corners[b]]);
const solidColor = Color3.FromHexString('#61efa5');
const triggerColor = Color3.FromHexString('#ffbf69');

type Bounds = { id: string; node: TransformNode; mode: string; size: Vector3 };

export function createRuntimeColliderPreview(scene: Scene, bounds: () => Iterable<Bounds>) {
  const meshes = new Map<string, ReturnType<typeof CreateLineSystem>>();
  let mode: ColliderPreviewMode = 'off';
  let selected = '';
  function update() {
    if (mode === 'off' && !meshes.size) return;
    const active = new Set<string>();
    if (mode !== 'off') for (const bound of bounds()) {
      if ((mode === 'selected' && bound.id !== selected) || !bound.node.isEnabled() ||
          bound.size.x <= 0 || bound.size.y <= 0 || bound.size.z <= 0) continue;
      active.add(bound.id);
      let mesh = meshes.get(bound.id);
      if (!mesh) {
        mesh = CreateLineSystem('debug-collider-' + bound.id, { lines }, scene);
        mesh.color = bound.mode === 'trigger' ? triggerColor : solidColor;
        mesh.isPickable = false;
        mesh.renderingGroupId = 1;
        meshes.set(bound.id, mesh);
      }
      // Physics boxes use scene axes, regardless of the meshes’ rotation.
      mesh.position.copyFrom(bound.node.position);
      mesh.scaling.copyFrom(bound.size);
    }
    for (const [id, mesh] of meshes) if (!active.has(id)) {
      mesh.dispose();
      meshes.delete(id);
    }
  }
  const observer = scene.onBeforeRenderObservable.add(update);
  return {
    set(modeValue: ColliderPreviewMode, id: string) { mode = modeValue; selected = id; },
    dispose() {
      scene.onBeforeRenderObservable.remove(observer);
      for (const mesh of meshes.values()) mesh.dispose();
    },
  };
}

export function createColliderPreview(scene: Scene, nodes: ReadonlyMap<string, TransformNode>, sources: SceneNode[]) {
  const colliders = sources.flatMap(source => {
    const collider = source.components.find(component => component.type === 'collider');
    const node = nodes.get(source.id);
    if (!collider || !node) return [];
    const size = resolveColliderSize(source, collider);
    if (!size) return [];
    const fixedSize = Vector3.FromArray(size);
    return [{
      id: source.id, node, mode: collider.mode,
      get size() { return collider.sizeSource === 'scale' ? node.scaling : fixedSize; },
    }];
  });
  const preview = createRuntimeColliderPreview(scene, () => colliders);
  let mode: ColliderPreviewMode = 'off';
  let selected = '';
  return {
    select(id: string) { selected = id; preview.set(mode, selected); },
    setMode(value: ColliderPreviewMode) { mode = value; preview.set(mode, selected); },
    dispose: preview.dispose,
  };
}
