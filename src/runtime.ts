import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { movableNode, type Project } from './project';

export function createRuntime(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true);
  let scene: Scene | undefined;
  let update = (_seconds: number) => {};
  const keys = new Set<string>();
  const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);

  function onKeyDown(event: KeyboardEvent) {
    if (!movementKeys.has(event.code)) return;
    event.preventDefault();
    keys.add(event.code);
  }
  const onKeyUp = (event: KeyboardEvent) => { keys.delete(event.code); };
  const clearKeys = () => keys.clear();
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('blur', clearKeys);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('visibilitychange', clearKeys);
  const observer = new ResizeObserver(() => engine.resize());
  observer.observe(canvas);

  engine.runRenderLoop(() => {
    if (!scene) return;
    update(Math.min(engine.getDeltaTime() / 1000, 0.05));
    scene.render();
  });

  function load(project: Project, playing: boolean) {
    keys.clear();
    const source = project.scenes[0];
    const next = new Scene(engine);
    next.clearColor = new Color4(0.09, 0.13, 0.20, 1);
    const cameras = new Map<string, FreeCamera>();
    const actor = movableNode(project);
    let move = (_seconds: number) => {};
    try {
      for (const node of source.nodes) {
        const position = Vector3.FromArray(node.transform.position);
        const rotation = Vector3.FromArray(node.transform.rotation).scale(Math.PI / 180);
        for (const component of node.components) {
          switch (component.type) {
            case 'camera': {
              const camera = new FreeCamera(node.id, position, next);
              camera.rotation.copyFrom(rotation);
              cameras.set(node.id, camera);
              break;
            }
            case 'light': {
              const light = new HemisphericLight(node.id, Vector3.Up(), next);
              light.intensity = 0.9;
              break;
            }
            case 'mesh': {
              const box = component.primitive === 'box';
              const mesh = box ? CreateBox(node.id, {}, next) : CreateGround(node.id, { width: 24, height: 24 }, next);
              mesh.position.copyFrom(position);
              mesh.rotation.copyFrom(rotation);
              mesh.scaling.copyFrom(Vector3.FromArray(node.transform.scale));
              const material = new StandardMaterial(node.id, next);
              material.diffuseColor = Color3.FromHexString(box ? '#FFAA54' : '#476483');
              mesh.material = material;
              const motion = node.components.find(c => c.type === 'keyboardMovement');
              if (playing && node === actor && motion) {
                move = seconds => {
                  const x = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
                  const z = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
                  if (x || z) mesh.position.addInPlaceFromFloats(
                    x * motion.speed * seconds / Math.hypot(x, z), 0,
                    z * motion.speed * seconds / Math.hypot(x, z),
                  );
                };
              }
              break;
            }
          }
        }
      }
      next.activeCamera = cameras.get(source.activeCameraId)!;
    } catch (error) {
      next.dispose();
      throw error;
    }
    scene?.dispose();
    scene = next;
    update = move;
  }

  return {
    load,
    dispose() {
      observer.disconnect();
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('blur', clearKeys);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', clearKeys);
      engine.dispose();
    },
  };
}
