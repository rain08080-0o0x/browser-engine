import { subtree } from './scene-edit';
import type { SceneData, SceneNode } from './project';
import { createScriptHost, type ScriptCommand, type ScriptPayload } from './script-host';
import { createGameUi } from './game-ui';
import type { GameAction } from './project';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { startScene, type Project, type AssetFiles } from './project';
import { createScene } from './scene';
import { createTouchControls } from './touch-controls';

export function createRuntime(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true);
  let current: ReturnType<typeof createScene> | undefined;
  const overlay = document.getElementById('game-ui')!;
  let ui: ReturnType<typeof createGameUi> | undefined;
  let audioStarted = false;
  let accumulator = 0;
  let running = false;
  const diagnosticsEnabled = new URLSearchParams(location.search).get('diagnostics') === '1';
  let controlledNodeId: string | undefined;
  if (diagnosticsEnabled) {
    canvas.addEventListener('browser-engine:position', event => {
      const reply = (event as CustomEvent<(position: number[] | undefined) => void>).detail;
      if (typeof reply !== 'function') return;
      reply(controlledNodeId ? current?.nodes.get(controlledNodeId)?.position.asArray() : undefined);
    });
  }
  let score = 0;
  let nextSceneId: string | undefined;
  let projectData: Project | undefined;
  let sceneData: SceneData | undefined;
  let assetFiles: AssetFiles = {};
  const diagnostics = document.getElementById('script-log')!;
  const scripts = new Map<string, ReturnType<typeof createScriptHost>>();
  function report(message: string) {
    const row = document.createElement('li');
    row.textContent = message;
    diagnostics.append(row);
    if (diagnostics.children.length > 50) diagnostics.firstElementChild?.remove();
    document.getElementById('diagnostics')!.hidden = false;
  }
  const keys = new Set<string>();
  const touch = createTouchControls(document.getElementById('touch-controls')!, () => {
    canvas.focus({ preventScroll: true });
    startAudio();
  });
  const velocities = new Map<string, Vector3>();
  const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  const pressed = (...codes: string[]) => Number(codes.some(code => keys.has(code) || touch.keys.has(code)));
  function movement() {
    const x = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
    const z = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
    return new Vector3(x, 0, z).normalize();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!running || event.ctrlKey || event.metaKey || event.altKey || !event.code) return;
    startAudio();
    if (movementKeys.has(event.code) || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
  }
  const onKeyUp = (event: KeyboardEvent) => { keys.delete(event.code); };
  const clearKeys = () => { keys.clear(); touch.reset(); velocities.clear(); };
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

  function payload(id: string, argument?: string | number): ScriptPayload {
    const nodes = current?.nodes;
    return {
      objectId: id,
      grounded: current?.grounded(id) ?? false,
      position: nodes?.get(id)?.position.asArray() ?? [0, 0, 0],
      positions: nodes ? Array.from(nodes, ([nodeId, node]) => [nodeId, node.position.asArray()]) : [],
      keys: Array.from(new Set([...keys, ...touch.keys])),
      argument,
    };
  }

  function closeScripts() {
    for (const [id, script] of scripts) script.dispose(payload(id));
    scripts.clear();
  }

  function startScript(node: SceneNode, spawned = false) {
    const definition = node.components.find(component => component.type === 'script');
    if (!definition) return;
    if (scripts.size >= 16) {
      report(`${node.name}: 1シーンで実行できるスクリプトは16個です。`);
      return;
    }
    const owner = current;
    try {
      const wasm = definition.language === 'cpp' || definition.language === 'csharp';
      const asset = wasm ? projectData?.assets.find(item => item.id === definition.assetId) : undefined;
      const source = wasm ? (asset && assetFiles[asset.sha256]) : definition.source;
      if (source === undefined) throw new Error('WebAssembly素材が見つかりません。');
      const script = createScriptHost(source, definition.properties,
        command => { if (current === owner) applyScript(node.id, command); },
        message => {
          if (current !== owner) return;
          velocities.delete(node.id);
          report(`${node.name}: ${message}`);
        });
      scripts.set(node.id, script);
      if (spawned) script.event('onSpawn', () => payload(node.id, node.id));
      script.event('onStart', () => payload(node.id));
    } catch (error) { report(`${node.name}: ${String(error)}`); }
  }

  function destroy(id: string, notify = true) {
    if (!current) return;
    const target = current.nodes.get(id);
    if (!target) return;
    if (current.scene.activeCamera?.isDescendantOf(target)) {
      report('使用中のカメラを含むオブジェクトは削除できません。');
      return;
    }
    const removed = Array.from(current.nodes).filter(([, node]) => node === target || node.isDescendantOf(target));
    for (const [nodeId] of removed) {
      scripts.get(nodeId)?.dispose(payload(nodeId, nodeId), notify);
      scripts.delete(nodeId);
      velocities.delete(nodeId);
      ui?.removeNode(nodeId);
    }
    for (const [nodeId] of removed.reverse()) current.remove(nodeId);
  }

  function spawn(command: Extract<ScriptCommand, { type: 'spawn' }>) {
    const owner = current;
    if (!owner || !sceneData) return;
    const template = sceneData.nodes.find(node => node.id === command.templateId);
    if (!template) { report(`生成元が見つかりません: ${command.templateId}`); return; }
    const branch = subtree(sceneData, template.id);
    if (branch.some(node => node.components.some(component =>
      component.type === 'camera' || component.type === 'ui' || component.type === 'audio'))) {
      report('カメラ、UI、音声コンポーネントを含むオブジェクトは生成元にできません。');
      return;
    }
    if (owner.nodes.size + branch.length > 500) { report('オブジェクトの上限は500個です。'); return; }
    const ids = new Map(branch.map((node, index) => [
      node.id, node === template ? command.id : `${command.id}:${index}`,
    ]));
    if ([...ids.values()].some(id => owner.nodes.has(id))) { report('生成するIDが重複しています。'); return; }
    const instances = branch.map(node => ({
      ...node,
      id: ids.get(node.id)!,
      parentId: node === template ? null : ids.get(node.parentId!)!,
      transform: node === template ? command.transform : node.transform,
    }));
    const added: string[] = [];
    try {
      for (const node of instances) {
        const ready = owner.add(node);
        added.push(node.id);
        void ready.catch(error => {
          if (current === owner && owner.nodes.has(node.id)) {
            report(`生成したモデルの読み込みに失敗しました: ${String(error)}`);
            destroy(command.id);
          }
        });
      }
      for (const node of instances) {
        if (node.parentId !== null) owner.nodes.get(node.id)!.parent = owner.nodes.get(node.parentId)!;
      }
      for (const node of instances) startScript(node, true);
    } catch (error) {
      for (const id of added.reverse()) owner.remove(id);
      report(`オブジェクトを生成できません: ${String(error)}`);
    }
  }

  function applyScript(id: string, command: ScriptCommand) {
    switch (command.type) {
      case 'spawn': spawn(command); break;
      case 'destroy': destroy(command.id); break;
      case 'jump': current?.jump(id, command.height); break;
      case 'velocity':
        if (!document.hidden && document.activeElement === canvas) {
          velocities.set(id, new Vector3(command.x, 0, command.z));
        }
        break;
      case 'setPosition': current?.nodes.get(command.id)?.position.set(command.x, command.y, command.z); break;
      case 'moveObject': current?.nodes.get(command.id)?.position.addInPlaceFromFloats(command.x, command.y, command.z); break;
      case 'move': current?.nodes.get(id)?.position.addInPlaceFromFloats(command.x, command.y, command.z); break;
      case 'log': report(`${id}: ${command.text}`); break;
      case 'scene':
        if (projectData?.scenes.some(scene => scene.id === command.id)) nextSceneId ??= command.id;
        break;
      case 'sound':
        if (projectData?.assets.some(asset => asset.id === command.id && asset.kind === 'audio')) ui?.play(command.id);
        break;
      case 'addUi': ui?.addWidget(command); break;
      case 'enabled': current?.nodes.get(command.id)?.setEnabled(command.enabled); break;
      case 'text': ui?.setText(command.id, command.text); break;
    }
  }

  function load(project: Project, playing: boolean, files: AssetFiles = {}, sceneId = project.startSceneId) {
    const source = project.scenes.find(scene => scene.id === sceneId) ?? startScene(project);
    const next = createScene(engine, source, movement, !playing, project.assets, files, dispatch, (trigger, actor) => {
      scripts.get(trigger)?.event('onTriggerEnter', () => payload(trigger, actor));
      scripts.get(actor)?.event('onTriggerEnter', () => payload(actor, trigger));
    }, id => velocities.get(id));
    clearKeys();
    accumulator = 0;
    nextSceneId = undefined;
    projectData = project;
    sceneData = source;
    assetFiles = files;
    closeScripts();
    current?.dispose();
    ui?.dispose();
    ui = undefined;
    score = 0;
    audioStarted = false;
    running = playing;
    touch.show(playing && source.nodes.some(node => node.components.some(component => component.type === 'keyboardMovement') ||
      (node.components.some(component => component.type === 'script') && node.components.some(component =>
        component.type === 'mesh' || (component.type === 'collider' && component.mode === 'dynamic')))));
    controlledNodeId = playing ? source.nodes.find(node =>
      node.components.some(component => component.type === 'keyboardMovement'))?.id ??
      source.nodes.find(node => node.components.some(component => component.type === 'script') &&
        node.components.some(component => component.type === 'collider' && component.mode === 'dynamic'))?.id : undefined;
    current = next;
    if (playing) {
      ui = createGameUi(overlay, source, project.assets, files, dispatch, action => {
        for (const [id, script] of scripts) script.event('onAction', () => payload(id, action));
      });
      diagnostics.replaceChildren();
      document.getElementById('diagnostics')!.hidden = true;
      for (const node of source.nodes) startScript(node);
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
        for (const [id, script] of scripts) script.event('onUpdate', () => payload(id, 1 / 60));
        accumulator -= 1 / 60;
        if (nextSceneId) break;
      }
    }
    if (nextSceneId && projectData) {
      const target = nextSceneId;
      nextSceneId = undefined;
      try {
        const next = load(projectData, true, assetFiles, target);
        canvas.focus({ preventScroll: true });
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
      touch.dispose();
      canvas.removeEventListener('pointerdown', startAudio);
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('blur', clearKeys);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      closeScripts();
      ui?.dispose();
      current?.dispose();
      engine.dispose();
    },
  };
}
