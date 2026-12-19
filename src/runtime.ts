import { createGameInput, mergeInput } from './game-input';
import type { InputSnapshot } from './input-config';
import { subtree } from './scene-edit';
import type { SceneData, SceneNode } from './project';
import { createScriptHost, type ScriptCommand, type ScriptPayload } from './script-host';
import { createGameUi } from './game-ui';
import { accessGameSave } from './game-saves';
import type { GameAction } from './project';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { startScene, type Project, type AssetFiles } from './project';
import { createScene } from './scene';
import { createRuntimeColliderPreview, type ColliderPreviewMode } from './collider-preview';
import { createTouchControls } from './touch-controls';

const fixedSeconds = 1 / 60;
const cameraLocalForward = Vector3.Forward();
type DebugState = 'running' | 'pausing' | 'paused' | 'stepping';
type LogLevel = 'log' | 'warning' | 'error';

export function createRuntime(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true);
  let current: ReturnType<typeof createScene> | undefined;
  const overlay = document.getElementById('game-ui')!;
  let ui: ReturnType<typeof createGameUi> | undefined;
  let audioStarted = false;
  let accumulator = 0;
  let running = false;
  const cameraForward = Vector3.Zero();
  let debugState: DebugState = 'running';
  let debugDeadline = 0;
  let debugBudget = 0;
  let debugFrame = 0;
  let sceneSerial = 0;
  let nodeRevision = 0;
  let debugSelection = '';
  let previewMode: ColliderPreviewMode = 'off';
  let preview: ReturnType<typeof createRuntimeColliderPreview> | undefined;
  let stepKeys: string[] | undefined;
  let stagedKeys: string[] = [];
  let stagedInput: InputSnapshot = {};
  let inputFrame: InputSnapshot = {};
  const pendingInput = new Map<string, InputSnapshot>();
  const nodeNames = new Map<string, string>();
  const pendingAssets = new Set<Promise<unknown>>();
  const player = new URLSearchParams(location.search).get('mode') === 'player';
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
  const pendingRequests = new WeakMap<ReturnType<typeof createScriptHost>, number>();
  const retiringScripts = new Set<ReturnType<typeof createScriptHost>>();
  function report(message: string, level: LogLevel = 'error', nodeId?: string, category = '実行') {
    if (player && !diagnosticsEnabled) return;
    const row = document.createElement('li');
    row.dataset.level = level;
    row.dataset.scene = String(sceneSerial);
    row.dataset.sceneName = sceneData?.name ?? '';
    row.dataset.category = category;
    row.dataset.time = new Date().toLocaleTimeString();
    if (nodeId) {
      row.dataset.node = nodeId;
      row.dataset.nodeName = nodeNames.get(nodeId) ?? nodeId;
    }
    row.textContent = message.slice(0, 2000);
    diagnostics.append(row);
    if (diagnostics.children.length > 500) diagnostics.firstElementChild?.remove();
    if (player) document.getElementById('diagnostics')!.hidden = false;
  }
  const keys = new Set<string>();
  const touch = createTouchControls(document.getElementById('touch-controls')!, () => {
    canvas.focus({ preventScroll: true });
    startAudio();
  }, () => input.syncButtons());
  const input = createGameInput(canvas, keys, () => touch);
  const velocities = new Map<string, Vector3>();
  const velocityOwners = new Map<string, string>();
  const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  const liveKeys = () => Array.from(new Set([...keys, ...touch.keys]));
  const pressed = (...codes: string[]) => Number(codes.some(code =>
    stepKeys ? stepKeys.includes(code) : keys.has(code) || touch.keys.has(code)));
  function movement() {
    const x = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
    const z = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
    return new Vector3(x, 0, z).normalize();
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!running || event.ctrlKey || event.metaKey || event.altKey || !event.code) return;
    if (debugState === 'running') startAudio();
    if (movementKeys.has(event.code) || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
    input.syncButtons();
  }
  const onKeyUp = (event: KeyboardEvent) => { if (keys.delete(event.code)) input.syncButtons(); };
  const clearKeys = () => { keys.clear(); touch.reset(); input.reset(); };
  canvas.addEventListener('keydown', onKeyDown);
  function onCanvasBlur() {
    if (debugState === 'paused') { stagedKeys = liveKeys(); stagedInput = input.take(fixedSeconds); }
    clearKeys();
  }
  canvas.addEventListener('blur', onCanvasBlur);
  window.addEventListener('keyup', onKeyUp);
  function onVisibilityChange() {
    clearKeys();
    accumulator = 0;
    stagedKeys = [];
    stagedInput = {};
    pendingInput.clear();
    syncPause();
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', onVisibilityChange);
  const observer = new ResizeObserver(() => engine.resize());
  observer.observe(canvas);

  function syncPause() {
    const paused = document.hidden || debugState !== 'running';
    current?.setPaused(paused);
    ui?.setPaused(paused);
  }

  function startAudio() {
    if (!ui || audioStarted || debugState !== 'running') return;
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

  function payload(id: string, argument?: string | number, actions = inputFrame): ScriptPayload {
    const nodes = current?.nodes;
    const camera = current?.scene.activeCamera;
    camera?.getDirectionToRef(cameraLocalForward, cameraForward);
    const horizontal = camera ? Math.hypot(cameraForward.x, cameraForward.z) : 0;
    return {
      objectId: id,
      grounded: current?.grounded(id) ?? false,
      position: nodes?.get(id)?.position.asArray() ?? [0, 0, 0],
      positions: nodes ? Array.from(nodes, ([nodeId, node]) => [nodeId, node.position.asArray()]) : [],
      keys: stepKeys ?? liveKeys(),
      actions,
      cameraForward: horizontal > 1e-6 ? [cameraForward.x / horizontal, cameraForward.z / horizontal] : [0, 1],
      argument,
    };
  }

  function closeScripts() {
    for (const [id, script] of scripts) script.dispose(payload(id));
    scripts.clear();
    retiringScripts.clear();
  }

  function startScript(node: SceneNode, spawned = false) {
    const definition = node.components.find(component => component.type === 'script');
    if (!definition) return;
    if (scripts.size >= 16) {
      report(`${node.name}: 1シーンで実行できるスクリプトは16個です。`, 'warning', node.id);
      return;
    }
    const owner = current;
    try {
      const compiledLanguage = definition.language === 'cpp' || definition.language === 'csharp';
      if (compiledLanguage && !definition.assetId) throw new Error('スクリプトを含むゲームをエディタからビルドしてください。');
      const wasm = compiledLanguage && definition.assetId;
      const asset = wasm ? projectData?.assets.find(item => item.id === definition.assetId) : undefined;
      const source = wasm ? (asset && assetFiles[asset.sha256]) : definition.source;
      if (source === undefined) throw new Error('WebAssembly素材が見つかりません。');
      const script = createScriptHost(source, definition.properties,
        command => { if (current === owner) applyScript(node.id, command); },
        message => {
          if (current !== owner) return;
          releaseVelocity(node.id);
          report(`${node.name}: ${message}`, 'error', node.id, 'スクリプト');
        });
      scripts.set(node.id, script);
      if (spawned) script.event('onSpawn', () => payload(node.id, node.id));
      script.event('onStart', () => payload(node.id));
    } catch (error) { report(`${node.name}: ${String(error)}`, 'error', node.id, 'スクリプト'); }
  }

  function releaseVelocity(id: string) {
    for (const [target, owner] of velocityOwners) {
      if (target !== id && owner !== id) continue;
      velocityOwners.delete(target);
      velocities.delete(target);
    }
  }

  function destroy(id: string, notify = true) {
    if (!current) return;
    const target = current.nodes.get(id);
    if (!target) return;
    const cameraOwner = current.nodes.get(current.scene.activeCamera?.id ?? '');
    if (cameraOwner && (cameraOwner === target || cameraOwner.isDescendantOf(target))) {
      report('使用中のカメラを含むオブジェクトは削除できません。', 'warning', id);
      return;
    }
    const removed = Array.from(current.nodes).filter(([, node]) => node === target || node.isDescendantOf(target));
    for (const [nodeId] of removed) {
      const script = scripts.get(nodeId);
      if (script) {
        script.dispose(payload(nodeId, nodeId), notify);
        retiringScripts.add(script);
      }
      scripts.delete(nodeId);
      pendingInput.delete(nodeId);
      nodeNames.delete(nodeId);
      releaseVelocity(nodeId);
      ui?.removeNode(nodeId);
    }
    for (const [nodeId] of removed.reverse()) current.remove(nodeId);
    nodeRevision++;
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
        nodeNames.set(node.id, node.name);
        trackAssets(ready);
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
      nodeRevision++;
      for (const node of instances) startScript(node, true);
    } catch (error) {
      for (const id of added.reverse()) { owner.remove(id); nodeNames.delete(id); }
      nodeRevision++;
      report(`オブジェクトを生成できません: ${String(error)}`);
    }
  }

  function scriptRequest(id: string, requestId: string, event: 'onQueryResult' | 'onSaveResult',
    work: () => Promise<Pick<ScriptPayload, 'hits' | 'save'>>, fallback: Pick<ScriptPayload, 'hits' | 'save'>,
    failure: string) {
    const owner = current;
    const script = scripts.get(id);
    if (!owner || !script) return;
    const count = pendingRequests.get(script) ?? 0;
    if (count >= 8) return;
    pendingRequests.set(script, count + 1);
    const stillActive = () => current === owner && scripts.get(id) === script;
    const result = work().catch(error => {
      if (stillActive()) report(`${failure}: ${String(error)}`, 'warning', id);
      return fallback;
    }).then(values => {
      pendingRequests.set(script, (pendingRequests.get(script) ?? 1) - 1);
      if (stillActive()) script.event(event, () => ({ ...payload(id, requestId), ...values }));
    });
    trackAssets(result);
  }

  function applyScript(id: string, command: ScriptCommand) {
    if (debugState !== 'running' && debugBudget-- <= 0) return;
    switch (command.type) {
      case 'spawn': spawn(command); break;
      case 'destroy': destroy(command.id); break;
      case 'jump': current?.jump(id, command.height); break;
      case 'velocity': {
        const target = command.id ?? id;
        if (current?.nodes.has(target)) {
          velocities.set(target, new Vector3(command.x, 0, command.z));
          velocityOwners.set(target, id);
        }
        break;
      }
      case 'rotation': {
        const target = current?.nodes.get(command.id);
        if (!target) break;
        const radians = Math.PI / 180;
        target.rotationQuaternion = null;
        target.rotation.set(command.x * radians, command.y * radians, command.z * radians);
        break;
      }
      case 'playAnimation': current?.playAnimation(command.id, command); break;
      case 'stopAnimation': current?.stopAnimation(command.id); break;
      case 'raycast':
      case 'overlapSphere': {
        const owner = current;
        if (owner) scriptRequest(id, command.id, 'onQueryResult', async () => ({ hits: await owner.query(command, id) }),
          { hits: [] }, '当たり判定を検索できません');
        break;
      }
      case 'saveData':
      case 'loadData':
      case 'deleteData': {
        if (!projectData) break;
        const projectKey = JSON.stringify([player ? 'player' : 'preview', projectData.saveId ?? projectData.id]);
        scriptRequest(id, command.id, 'onSaveResult', async () => ({ save: await accessGameSave(projectKey, command) }),
          { save: { status: 'error', value: '' } }, 'ゲームデータを読み書きできません');
        break;
      }
      case 'setPosition': current?.nodes.get(command.id)?.position.set(command.x, command.y, command.z); break;
      case 'moveObject': current?.nodes.get(command.id)?.position.addInPlaceFromFloats(command.x, command.y, command.z); break;
      case 'move': current?.nodes.get(id)?.position.addInPlaceFromFloats(command.x, command.y, command.z); break;
      case 'log': report(`${id}: ${command.text}`, 'log', id, 'スクリプト'); break;
      case 'scene':
        if (projectData?.scenes.some(scene => scene.id === command.id)) nextSceneId ??= command.id;
        break;
      case 'sound':
        if (projectData?.assets.some(asset => asset.id === command.id && asset.kind === 'audio')) ui?.play(command.id);
        break;
      case 'addUi': ui?.addWidget(command); break;
      case 'enabled': current?.nodes.get(command.id)?.setEnabled(command.enabled); break;
      case 'text': ui?.setText(command.id, command.text); break;
      case 'uiValue': ui?.setValue(command.id, command.value); break;
    }
  }

  function trackAssets(ready: Promise<unknown>) {
    pendingAssets.add(ready);
    void ready.then(() => pendingAssets.delete(ready), () => pendingAssets.delete(ready));
  }

  function load(project: Project, playing: boolean, files: AssetFiles = {}, sceneId = project.startSceneId,
    transition = false) {
    const source = project.scenes.find(scene => scene.id === sceneId) ?? startScene(project);
    const next = createScene(engine, source, movement, !playing, project.assets, files, dispatch, (trigger, actor) => {
      scripts.get(trigger)?.event('onTriggerEnter', () => payload(trigger, actor));
      scripts.get(actor)?.event('onTriggerEnter', () => payload(actor, trigger));
    }, id => velocities.get(id), (message, id) => report(message, 'warning', id),
    (id, clip) => scripts.get(id)?.event('onAnimationEnd', () => payload(id, clip)));
    clearKeys();
    input.configure(project.input, playing);
    inputFrame = {};
    pendingInput.clear();
    stagedInput = {};
    velocities.clear();
    velocityOwners.clear();
    accumulator = 0;
    nextSceneId = undefined;
    projectData = project;
    sceneData = source;
    sceneSerial++;
    nodeRevision++;
    debugSelection = '';
    nodeNames.clear();
    for (const node of source.nodes) nodeNames.set(node.id, node.name);
    pendingAssets.clear();
    if (playing) trackAssets(next.ready);
    if (!transition) {
      debugState = 'running';
      debugFrame = 0;
      stepKeys = undefined;
      stagedKeys = [];
    }
    assetFiles = files;
    closeScripts();
    preview?.dispose();
    preview = undefined;
    current?.dispose();
    ui?.dispose();
    ui = undefined;
    score = 0;
    audioStarted = false;
    running = playing;
    touch.show(playing && source.nodes.some(node => node.components.some(component =>
      component.type === 'keyboardMovement' || component.type === 'characterController' || component.type === 'followCamera') ||
      (node.components.some(component => component.type === 'script') && node.components.some(component =>
        component.type === 'mesh' || (component.type === 'collider' && component.mode === 'dynamic')))),
    project.input?.some(action => action.type === 'button' && action.bindings.some(binding =>
      binding.device === 'touch' && binding.control === 'attack')));
    controlledNodeId = playing ? source.nodes.find(node =>
      node.components.some(component => component.type === 'keyboardMovement' || component.type === 'characterController'))?.id ??
      source.nodes.find(node => node.components.some(component => component.type === 'script') &&
        node.components.some(component => component.type === 'collider' && component.mode === 'dynamic'))?.id : undefined;
    current = next;
    if (playing) {
      ui = createGameUi(overlay, source, project.assets, files, dispatch, action => {
        for (const [id, script] of scripts) script.event('onAction', () => payload(id, action));
      });
      if (!transition && diagnosticsEnabled) diagnostics.replaceChildren();
      if (!player) {
        preview = createRuntimeColliderPreview(next.scene, next.colliderBounds);
        preview.set(previewMode, debugSelection);
      }
      for (const node of source.nodes) startScript(node);
      ui.mount(score);
      syncPause();
    }
    return next;
  }

  function tick(step: boolean) {
    if (!current?.simulationReady) return;
    inputFrame = step && document.activeElement !== canvas ? stagedInput : input.take(fixedSeconds);
    current.update(fixedSeconds, inputFrame);
    if (step) current.stepAnimations(fixedSeconds);
    for (const [id, script] of scripts) {
      pendingInput.set(id, mergeInput(pendingInput.get(id), inputFrame));
      script.event('onUpdate', () => {
        const actions = pendingInput.get(id) ?? inputFrame;
        pendingInput.delete(id);
        return payload(id, fixedSeconds, actions);
      }, step);
    }
    debugFrame++;
  }

  function transitionScene() {
    if (!nextSceneId || !projectData) return false;
    const target = nextSceneId;
    nextSceneId = undefined;
    try {
      const next = load(projectData, true, assetFiles, target, true);
      if (debugState === 'running') canvas.focus({ preventScroll: true });
      startAudio();
      void next.ready.catch(error => {
        if (current === next) report(`モデルの読み込みに失敗しました: ${String(error)}`);
      });
      return true;
    } catch (error) {
      report(`シーンの切り替えに失敗しました: ${String(error)}`);
      return false;
    }
  }

  function settleDebug() {
    const pending = [...scripts.values(), ...retiringScripts].filter(script => !script.idle);
    const exhausted = debugBudget < 0 || performance.now() >= debugDeadline;
    if (!exhausted && (pending.length || pendingAssets.size)) return;
    if (exhausted) {
      report('デバッグ更新の処理待ちが上限に達しました。', 'warning', undefined, 'デバッグ');
      for (const script of pending) script.cancel('デバッグ更新がタイムアウトしました。');
    }
    if (!exhausted && transitionScene()) return;
    nextSceneId = undefined;
    stepKeys = undefined;
    stagedKeys = [];
    stagedInput = {};
    clearKeys();
    debugState = 'paused';
  }

  function togglePause() {
    if (!running || debugState === 'stepping' || debugState === 'pausing') return;
    const wasPaused = debugState === 'paused';
    debugState = wasPaused ? 'running' : 'pausing';
    debugDeadline = performance.now() + 2000;
    debugBudget = 256;
    clearKeys();
    stagedKeys = [];
    stagedInput = {};
    pendingInput.clear();
    accumulator = 0;
    syncPause();
    if (wasPaused) { canvas.focus({ preventScroll: true }); startAudio(); }
    else settleDebug();
  }

  function stepFrame() {
    if (!running || debugState !== 'paused' || document.hidden || !current?.simulationReady) return;
    stepKeys = document.activeElement === canvas ? liveKeys() : stagedKeys;
    debugState = 'stepping';
    debugDeadline = performance.now() + 2000;
    debugBudget = 256;
    tick(true);
    settleDebug();
  }

  engine.runRenderLoop(() => {
    if (!current) return;
    for (const script of retiringScripts) if (script.idle) retiringScripts.delete(script);
    if (running && !document.hidden) {
      if (debugState === 'running') {
        accumulator = Math.min(accumulator + engine.getDeltaTime() / 1000, 4 * fixedSeconds);
        for (let count = 0; accumulator >= fixedSeconds && count < 4; count++) {
          tick(false);
          accumulator -= fixedSeconds;
          if (nextSceneId) break;
        }
        transitionScene();
      } else if (debugState !== 'paused') settleDebug();
    }
    current.scene.render();
  });

  return {
    load,
    debug: {
      report,
      togglePause,
      stepFrame,
      select(id: string) { debugSelection = id; preview?.set(previewMode, debugSelection); },
      setPreview(mode: ColliderPreviewMode) { previewMode = mode; preview?.set(previewMode, debugSelection); },
      snapshot() {
        const node = current?.nodes.get(debugSelection);
        return {
          running, state: debugState, frame: debugFrame, scene: sceneSerial, revision: nodeRevision,
          names: nodeNames as ReadonlyMap<string, string>, selected: debugSelection,
          position: node?.position.asArray(), grounded: node && current?.grounded(debugSelection),
        };
      },
    },
    dispose() {
      observer.disconnect();
      input.dispose();
      touch.dispose();
      canvas.removeEventListener('pointerdown', startAudio);
      canvas.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('blur', onCanvasBlur);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onVisibilityChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      closeScripts();
      preview?.dispose();
      ui?.dispose();
      current?.dispose();
      engine.dispose();
    },
  };
}
