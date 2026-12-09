import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import type { Transform } from './project';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { ArcRotateCameraPointersInput } from '@babylonjs/core/Cameras/Inputs/arcRotateCameraPointersInput';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import type { createRuntime } from './runtime';

type LoadedScene = ReturnType<ReturnType<typeof createRuntime>['load']>;

type Mode = 'position' | 'rotation' | 'scale';

export function createEditorView(
  canvas: HTMLCanvasElement, select: (id: string) => void,
  commit: (id: string, transform: Transform) => void,
) {
  let camera: ArcRotateCamera | undefined;
  let scene: LoadedScene | undefined;
  let gizmos: GizmoManager | undefined;
  let mode: Mode = 'position';
  let dragging = false;
  let selected: string | undefined;
  function configure() {
    if (!gizmos) return;
    gizmos.positionGizmoEnabled = mode === 'position';
    gizmos.rotationGizmoEnabled = mode === 'rotation';
    gizmos.scaleGizmoEnabled = mode === 'scale';
    gizmos.attachToNode(selected ? scene?.nodes.get(selected) ?? null : null);
  }
  return {
    get dragging() { return dragging; },
    setMode(next: Mode) { mode = next; configure(); },
    detach() {
      dragging = false;
      gizmos?.dispose();
      gizmos = undefined;
      camera?.detachControl();
    },
    attach(loaded: LoadedScene) {
      const saved = camera && { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, target: camera.target.clone() };
      scene = loaded;
      camera = new ArcRotateCamera('editor-camera', saved?.alpha ?? -Math.PI / 2,
        saved?.beta ?? Math.PI / 3, saved?.radius ?? 13, saved?.target ?? Vector3.Zero(), loaded.scene);
      camera.lowerRadiusLimit = 2;
      camera.upperRadiusLimit = 100;
      const pointerInput = camera.inputs.attached.pointers;
      if (pointerInput instanceof ArcRotateCameraPointersInput) pointerInput.buttons = [1, 2];
      camera.attachControl(canvas, false);
      canvas.oncontextmenu = event => event.preventDefault();
      loaded.scene.activeCamera = camera;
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
        if (!dragging && typeof id === 'string') select(id);
      }, PointerEventTypes.POINTERPICK);
    },
    highlight(id: string) {
      selected = id;
      configure();
      for (const mesh of scene?.scene.meshes ?? []) {
        mesh.showBoundingBox = mesh.metadata?.nodeId === selected;
      }
    },
  };
}
