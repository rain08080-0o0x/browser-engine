import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { startScene, type Project, type AssetFiles } from './project';
import { createScene } from './scene';

export function createRuntime(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true);
  let current: ReturnType<typeof createScene> | undefined;
  const keys = new Set<string>();
  const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  const pressed = (...codes: string[]) => Number(codes.some(code => keys.has(code)));
  function movement() {
    const x = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
    const z = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
    return new Vector3(x, 0, z).normalize();
  }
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
    if (!current) return;
    current.update(Math.min(engine.getDeltaTime() / 1000, 0.05));
    current.scene.render();
  });

  return {
    load(project: Project, playing: boolean, files: AssetFiles = {}) {
      const next = createScene(engine, startScene(project), movement, !playing, project.assets, files);
      clearKeys();
      current?.dispose();
      current = next;
      return next;
    },
    dispose() {
      observer.disconnect();
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('blur', clearKeys);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', clearKeys);
      current?.dispose();
      engine.dispose();
    },
  };
}
