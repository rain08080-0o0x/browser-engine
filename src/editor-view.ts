import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { ArcRotateCameraPointersInput } from '@babylonjs/core/Cameras/Inputs/arcRotateCameraPointersInput';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import type { createRuntime } from './runtime';

type LoadedScene = ReturnType<ReturnType<typeof createRuntime>['load']>;

export function createEditorView(canvas: HTMLCanvasElement, select: (id: string) => void) {
  let camera: ArcRotateCamera | undefined;
  let scene: LoadedScene | undefined;
  let selected: string | undefined;
  return {
    detach() {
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
      loaded.scene.onPointerObservable.add(info => {
        const id = info.pickInfo?.pickedMesh?.metadata?.nodeId;
        if (typeof id === 'string') select(id);
      }, PointerEventTypes.POINTERPICK);
    },
    highlight(id: string) {
      selected = id;
      for (const mesh of scene?.scene.meshes ?? []) {
        mesh.showBoundingBox = mesh.metadata?.nodeId === selected;
      }
    },
  };
}
