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

export function createColliderPreview(scene: Scene, nodes: ReadonlyMap<string, TransformNode>, sources: SceneNode[]) {
  const colliders = sources.flatMap(source => {
    const collider = source.components.find(component => component.type === 'collider');
    const node = nodes.get(source.id);
    if (!collider || !node) return [];
    const size = resolveColliderSize(source, collider);
    if (!size) return [];
    return [{
      id: source.id, node, collider, size: Vector3.FromArray(size),
      mesh: undefined as ReturnType<typeof CreateLineSystem> | undefined,
    }];
  });
  let mode: ColliderPreviewMode = 'off';
  let selected: string | undefined;
  let visible: typeof colliders = [];

  function update() {
    for (const { node, collider, size, mesh } of visible) {
      if (!mesh) continue;
      const dimensions = collider.sizeSource === 'scale' ? node.scaling : size;
      // The physics boxes are world-axis aligned, including while a gizmo rotates their visual model.
      const enabled = node.isEnabled() && dimensions.x > 0 && dimensions.y > 0 && dimensions.z > 0;
      mesh.setEnabled(enabled);
      if (!enabled) continue;
      mesh.position.copyFrom(node.position);
      mesh.scaling.copyFrom(dimensions);
    }
  }

  function refresh() {
    visible = colliders.filter(({ id }) => mode === 'all' || (mode === 'selected' && id === selected));
    const active = new Set(visible);
    for (const item of colliders) {
      if (!active.has(item)) {
        item.mesh?.dispose();
        item.mesh = undefined;
      } else if (!item.mesh) {
        const mesh = CreateLineSystem('editor-collider-' + item.id, { lines }, scene);
        mesh.color = item.collider.mode === 'trigger' ? triggerColor : solidColor;
        mesh.isPickable = false;
        mesh.renderingGroupId = 1;
        item.mesh = mesh;
      }
    }
    update();
  }

  const observer = scene.onBeforeRenderObservable.add(update);
  return {
    select(id: string) {
      if (selected === id) return;
      selected = id;
      if (mode === 'selected') refresh();
    },
    setMode(next: ColliderPreviewMode) {
      if (mode === next) return;
      mode = next;
      refresh();
    },
    dispose() {
      scene.onBeforeRenderObservable.remove(observer);
      for (const item of visible) item.mesh?.dispose();
    },
  };
}
