import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';

const edges = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

export function createCameraFrustum(scene: Scene) {
  const corners = Array.from({ length: 8 }, () => Vector3.Zero());
  const lines = edges.map(([a, b]) => [corners[a], corners[b]]);
  const mesh = CreateLineSystem('editor-camera-frustum', { lines, updatable: true }, scene);
  mesh.color = Color3.FromHexString('#8ddcff');
  mesh.isPickable = false;
  mesh.renderingGroupId = 1;
  mesh.setEnabled(false);

  let camera: Camera | undefined;
  let enabled = true;
  let dirty = true;
  const viewProjection = Matrix.Identity();
  const previous = Matrix.Zero();
  const inverse = Matrix.Identity();
  const observer = scene.onBeforeRenderObservable.add(() => {
    if (!camera || !enabled) return;
    camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(), viewProjection);
    if (!dirty && viewProjection.equals(previous)) return;
    dirty = false;
    previous.copyFrom(viewProjection);
    viewProjection.invertToRef(inverse);
    const engine = scene.getEngine();
    const low = engine.isNDCHalfZRange ? 0 : -1;
    const high = 1;
    const depths = engine.useReverseDepthBuffer ? [high, low] : [low, high];
    for (const [layer, depth] of depths.entries()) {
      const clip = [new Vector3(-1, -1, depth), new Vector3(1, -1, depth),
        new Vector3(1, 1, depth), new Vector3(-1, 1, depth)];
      for (let corner = 0; corner < clip.length; corner++) {
        Vector3.TransformCoordinatesToRef(clip[corner], inverse, corners[layer * 4 + corner]);
      }
    }
    CreateLineSystem(mesh.name, { lines, instance: mesh });
  });

  function refresh() {
    dirty = true;
    mesh.setEnabled(enabled && camera !== undefined);
  }
  return {
    select(value: Camera | undefined) {
      if (camera === value) return;
      camera = value;
      refresh();
    },
    setVisible(value: boolean) { enabled = value; refresh(); },
    dispose() { scene.onBeforeRenderObservable.remove(observer); mesh.dispose(); },
  };
}
