import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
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

type Bounds = {
  id: string; node: TransformNode; mode: string; size: Vector3;
  rotated?: boolean; capsule?: { height: number; radius: number };
};

function capsuleLines(height: number, radius: number) {
  const result: Vector3[][] = [];
  const half = height / 2 - radius;
  for (const y of [-half, half]) {
    result.push(Array.from({ length: 25 }, (_, i) => {
      const angle = i * 2 * Math.PI / 24;
      return new Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    }));
  }
  for (let i = 0; i < 8; i++) {
    const heading = i * 2 * Math.PI / 8;
    const radial = new Vector3(Math.cos(heading) * radius, 0, Math.sin(heading) * radius);
    const profile: Vector3[] = [];
    for (const sign of [-1, 1]) {
      for (let ring = 0; ring <= 6; ring++) {
        const angle = (sign < 0 ? 6 - ring : ring) * Math.PI / 12;
        profile.push(radial.scale(Math.cos(angle)).addInPlaceFromFloats(0, sign * (half + Math.sin(angle) * radius), 0));
      }
    }
    result.push(profile);
  }
  return result;
}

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
        const shape = bound.capsule ? capsuleLines(bound.capsule.height, bound.capsule.radius) : lines;
        mesh = CreateLineSystem('debug-collider-' + bound.id, { lines: shape }, scene);
        mesh.color = bound.mode === 'trigger' ? triggerColor : solidColor;
        mesh.isPickable = false;
        mesh.renderingGroupId = 1;
        meshes.set(bound.id, mesh);
      }
      mesh.position.copyFrom(bound.node.position);
      if (bound.rotated) {
        mesh.rotationQuaternion ??= Quaternion.Identity();
        if (bound.node.rotationQuaternion) mesh.rotationQuaternion.copyFrom(bound.node.rotationQuaternion);
        else Quaternion.FromEulerVectorToRef(bound.node.rotation, mesh.rotationQuaternion);
      }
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
  const colliders = sources.flatMap<Bounds>(source => {
    const collider = source.components.find(component => component.type === 'collider');
    const node = nodes.get(source.id);
    if (!node) return [];
    const character = source.components.find(component => component.type === 'characterController');
    if (character) return [{ id: source.id, node, mode: 'character', size: Vector3.One(),
      capsule: { radius: character.radius, height: character.height } }];
    if (!collider) return [];
    const size = resolveColliderSize(source, collider);
    if (!size) return [];
    const fixedSize = Vector3.FromArray(size);
    return [{
      id: source.id, node, mode: collider.mode, rotated: collider.rotated,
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
