import { createGameUi } from './game-ui';
import type { GameAction } from './project';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { startScene, type Project, type AssetFiles } from './project';
import { createScene } from './scene';

export function createRuntime(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true);
  let current: ReturnType<typeof createScene> | undefined;
  const overlay = document.getElementById('game-ui')!;
  let ui: ReturnType<typeof createGameUi> | undefined;
  let audioStarted = false;
  let accumulator = 0;
  let running = false;
  let score = 0;
  let nextSceneId: string | undefined;
  let projectData: Project | undefined;
  let assetFiles: AssetFiles = {};
  const keys = new Set<string>();
  const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  const pressed = (...codes: string[]) => Number(codes.some(code => keys.has(code)));
  function movement() {
    const x = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
    const z = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
    return new Vector3(x, 0, z).normalize();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!running || !movementKeys.has(event.code)) return;
    startAudio();
    event.preventDefault();
    keys.add(event.code);
  }
  const onKeyUp = (event: KeyboardEvent) => { keys.delete(event.code); };
  const clearKeys = () => keys.clear();
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('blur', clearKeys);
  window.addEventListener('keyup', onKeyUp);
  function onVisibilityChange() {
    clearKeys();
    accumulator = 0;
    ui?.setPaused(document.hidden);
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  const observer = new ResizeObserver(() => engine.resize());
  observer.observe(canvas);

  function startAudio() {
    if (!ui || audioStarted) return;
    audioStarted = true;
    ui.startAudio();
  }
  canvas.addEventListener('pointerdown', startAudio);

  function dispatch(actions: readonly GameAction[]) {
    for (const action of actions) {
      switch (action.type) {
        case 'scene':
          if (score >= (action.minimumScore ?? 0)) nextSceneId ??= action.sceneId;
          break;
        case 'score':
          score += action.amount;
          ui?.renderScore(score);
          break;
        case 'sound':
          ui?.play(action.assetId);
          break;
      }
    }
  }

  function load(project: Project, playing: boolean, files: AssetFiles = {}, sceneId = project.startSceneId) {
    const source = project.scenes.find(scene => scene.id === sceneId) ?? startScene(project);
    const next = createScene(engine, source, movement, !playing, project.assets, files, dispatch);
    clearKeys();
    accumulator = 0;
    nextSceneId = undefined;
    projectData = project;
    assetFiles = files;
    current?.dispose();
    ui?.dispose();
    ui = undefined;
    score = 0;
    audioStarted = false;
    running = playing;
    current = next;
    if (playing) {
      ui = createGameUi(overlay, source, project.assets, files, dispatch);
      ui.mount(score);
    }
    return next;
  }

  engine.runRenderLoop(() => {
    if (!current) return;
    if (running && !document.hidden) {
      accumulator = Math.min(accumulator + engine.getDeltaTime() / 1000, 4 / 60);
      for (let count = 0; accumulator >= 1 / 60 && count < 4; count++) {
        current.update(1 / 60);
        accumulator -= 1 / 60;
        if (nextSceneId) break;
      }
    }
    if (nextSceneId && projectData) {
      const target = nextSceneId;
      nextSceneId = undefined;
      try {
        const next = load(projectData, true, assetFiles, target);
        canvas.focus();
        startAudio();
        void next.ready.catch(error => { console.error('Scene asset load failed', error); });
      } catch (error) { console.error('Scene transition failed', error); }
    }
    current.scene.render();
  });

  return {
    load,
    dispose() {
      observer.disconnect();
      canvas.removeEventListener('pointerdown', startAudio);
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('blur', clearKeys);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      ui?.dispose();
      current?.dispose();
      engine.dispose();
    },
  };
}
