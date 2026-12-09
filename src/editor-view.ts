import { createCameraFrustum } from './camera-frustum';
import '@babylonjs/core/Culling/ray';
import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import type { Transform } from './project';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { attachNavigation } from './editor-navigation';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import type { createRuntime } from './runtime';

type LoadedScene = ReturnType<ReturnType<typeof createRuntime>['load']>;

type Mode = 'hand' | 'position' | 'rotation' | 'scale';

export function createEditorView(
  canvas: HTMLCanvasElement, select: (id: string) => void,
  commit: (id: string, transform: Transform) => void,
) {
  let camera: ArcRotateCamera | undefined;
  let scene: LoadedScene | undefined;
  let gizmos: GizmoManager | undefined;
  let mode: Mode = 'position';
  let dragging = false;
  let frustum: ReturnType<typeof createCameraFrustum> | undefined;
  let frustumVisible = true;
  let navigation: ReturnType<typeof attachNavigation> | undefined;
  let selected: string | undefined;
  function configure() {
    if (!gizmos) return;
    navigation?.setHand(mode === 'hand');
    gizmos.positionGizmoEnabled = mode === 'position';
    gizmos.rotationGizmoEnabled = mode === 'rotation';
    gizmos.scaleGizmoEnabled = mode === 'scale';
    gizmos.attachToNode(selected ? scene?.nodes.get(selected) ?? null : null);
  }
  return {
    get dragging() { return dragging; },
    setFrustumVisible(value: boolean) {
      frustumVisible = value;
      frustum?.setVisible(value);
    },
    get navigating() { return navigation?.active ?? false; },
    focusSelection() {
      const node = selected && scene?.nodes.get(selected);
      if (!camera || !node || dragging || navigation?.active) return;
      node.computeWorldMatrix(true);
      const meshes = node.getChildMeshes().filter(mesh => mesh.getTotalVertices() > 0);
      const bounds = meshes.length ? node.getHierarchyBoundingVectors(true) : undefined;
      camera.target.copyFrom(bounds ? bounds.min.add(bounds.max).scale(0.5) : node.getAbsolutePosition());
      const radius = bounds ? Vector3.Distance(bounds.min, bounds.max) / 2 : 1;
      const vertical = camera.fov / 2;
      const horizontal = Math.atan(Math.tan(vertical) * canvas.clientWidth / Math.max(1, canvas.clientHeight));
      camera.radius = Math.max(0.25, Math.min(500, radius * 1.15 / Math.sin(Math.max(0.01, Math.min(vertical, horizontal)))));
    },
    setMode(next: Mode) { mode = next; configure(); },
    detach() {
      dragging = false;
      gizmos?.dispose();
      gizmos = undefined;
      frustum?.dispose();
      frustum = undefined;
      navigation?.dispose();
      navigation = undefined;
    },
    attach(loaded: LoadedScene) {
      const saved = camera && { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, target: camera.target.clone() };
      scene = loaded;
      camera = new ArcRotateCamera('editor-camera', saved?.alpha ?? -Math.PI / 2,
        saved?.beta ?? Math.PI / 3, saved?.radius ?? 13, saved?.target ?? Vector3.Zero(), loaded.scene);
      camera.lowerRadiusLimit = 0.1;
      camera.upperRadiusLimit = 500;
      navigation = attachNavigation(canvas, camera, () => dragging);
      loaded.scene.activeCamera = camera;
      frustum = createCameraFrustum(loaded.scene);
      frustum.setVisible(frustumVisible);
      gizmos = new GizmoManager(loaded.scene);
      gizmos.usePointerToAttachGizmos = false;
      for (const kind of ['position', 'rotation', 'scale'] as const) {
        gizmos.positionGizmoEnabled = kind === 'position';
        gizmos.rotationGizmoEnabled = kind === 'rotation';
        gizmos.scaleGizmoEnabled = kind === 'scale';
        const gizmo = gizmos.gizmos[kind === 'position' ? 'positionGizmo' :
          kind === 'rotation' ? 'rotationGizmo' : 'scaleGizmo']!;
        gizmo.onDragStartObservable.add(() => { dragging = true; });
        gizmo.onDragEndObservable.add(() => {
          if (!dragging) return;
          dragging = false;
          const id = selected;
          const node = id && loaded.nodes.get(id);
          if (!id || !node) return;
          const rotation = node.rotationQuaternion?.toEulerAngles() ?? node.rotation;
          commit(id, {
            position: node.position.asArray(),
            rotation: rotation.scale(180 / Math.PI).asArray(),
            scale: node.scaling.asArray(),
          });
        });
      }
      configure();
      loaded.scene.onPointerObservable.add(info => {
        const id = info.pickInfo?.pickedMesh?.metadata?.nodeId;
        if (!dragging && !navigation?.active && info.event.button === 0 && typeof id === 'string') select(id);
      }, PointerEventTypes.POINTERPICK);
    },
    highlight(id: string) {
      selected = id;
      frustum?.select(scene?.cameras.get(id));
      configure();
      for (const mesh of scene?.scene.meshes ?? []) {
        mesh.showBoundingBox = mesh.metadata?.nodeId === selected;
      }
    },
  };
}
