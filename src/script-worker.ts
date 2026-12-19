import browserQuickJs from '@jitl/quickjs-singlefile-browser-release-sync';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';

let deadline = 0;
const initialized = newQuickJSWASMModuleFromVariant(browserQuickJs).then(quickJS => {
  const runtime = quickJS.newRuntime();
  runtime.setMemoryLimit(8 * 1024 * 1024);
  runtime.setMaxStackSize(256 * 1024);
  runtime.setInterruptHandler(() => Date.now() > deadline);
  return runtime.newContext();
});

const bootstrap = `
const __run = (() => {
  const stringify = JSON.stringify;
  let commands;
  let state;
  let serial = 0;
  const push = command => { if (commands && commands.length < 32) commands.push(command); };
  const api = Object.freeze({
    input: Object.freeze({
      pressed: name => state?.actions?.[name]?.pressed ?? false,
      justPressed: name => state?.actions?.[name]?.justPressed ?? false,
      justReleased: name => state?.actions?.[name]?.justReleased ?? false,
      axis: name => [...(state?.actions?.[name]?.axis ?? [0, 0])],
    }),
    jump: height => push({ type: 'jump', height }),
    isGrounded: () => state?.grounded ?? false,
    setMoveVelocity: (x, z) => push({ type: 'velocity', x, z }),
    cameraMove: (side, forward) => {
      const [x, z] = state?.cameraForward ?? [0, 1];
      return [side * z + forward * x, forward * z - side * x];
    },
    setObjectMoveVelocity: (id, x, z) => push({ type: 'velocity', id, x, z }),
    setRotation: (id, x, y, z) => push({ type: 'rotation', id, x, y, z }),
    playAnimation: (id, clip, loop = false, speed = 1) => push({ type: 'playAnimation', id, clip, loop, speed }),
    stopAnimation: id => push({ type: 'stopAnimation', id }),
    raycast: (id, origin, direction, distance, filter = 'all') => push({ type: 'raycast', id, origin, direction, distance, filter }),
    overlapSphere: (id, origin, radius, filter = 'all') => push({ type: 'overlapSphere', id, origin, radius, filter }),
    queryHitCount: () => state?.hits?.length ?? 0,
    queryHitId: index => state?.hits?.[index]?.id ?? '',
    queryHitDistance: index => state?.hits?.[index]?.distance ?? -1,
    queryHitPoint: index => [...(state?.hits?.[index]?.point ?? [])],
    queryHitNormal: index => [...(state?.hits?.[index]?.normal ?? [])],
    saveData: (id, value) => push({ type: 'saveData', id, value }),
    loadData: id => push({ type: 'loadData', id }),
    deleteData: id => push({ type: 'deleteData', id }),
    saveStatus: () => state?.save?.status ?? '',
    saveValue: () => state?.save?.value ?? '',
    move: (x, y, z) => push({ type: 'move', x, y, z }),
    log: text => push({ type: 'log', text: String(text).slice(0, 512) }),
    loadScene: id => push({ type: 'scene', id }),
    playSound: id => push({ type: 'sound', id }),
    addUi: (id, kind, text, left, top, assetId) =>
      push({ type: 'addUi', id, kind, text, left, top, assetId }),
    setEnabled: (id, enabled) => push({ type: 'enabled', id, enabled }),
    setText: (id, text) => push({ type: 'text', id, text: String(text).slice(0, 200) }),
    setUiValue: (id, value) => push({ type: 'uiValue', id, value }),
    get objectId() { return state?.objectId; },
    spawn: (templateId, transform) => {
      if (!commands || commands.length >= 32) return null;
      const id = spawnPrefix + ":" + ++serial;
      push({ type: 'spawn', id, templateId, transform });
      return id;
    },
    destroy: id => push({ type: 'destroy', id: id ?? state?.objectId }),
    getPosition: id => {
      if (typeof id !== 'string') return null;
      const entry = state?.positions.find(entry => entry[0] === id);
      return entry ? entry[1].slice() : null;
    },
    setPosition: (id, x, y, z) => push({ type: 'setPosition', id, x, y, z }),
    moveObject: (id, x, y, z) => push({ type: 'moveObject', id, x, y, z }),
    get position() { return state?.position?.slice(); },
    isPressed: key => state?.keys?.includes(key) ?? false,
  });
  Object.defineProperty(globalThis, 'api', { value: api });
  return (name, payload) => {
    commands = [];
    state = payload;
    try {
      const callback = name === 'onSpawn' ? (typeof onSpawn === 'function' ? onSpawn : undefined)
        : name === 'onStart' ? (typeof onStart === 'function' ? onStart : undefined)
        : name === 'onUpdate' ? (typeof onUpdate === 'function' ? onUpdate : undefined)
        : name === 'onTriggerEnter' ? (typeof onTriggerEnter === 'function' ? onTriggerEnter : undefined)
        : name === 'onAction' ? (typeof onAction === 'function' ? onAction : undefined)
        : name === 'onAnimationEnd' ? (typeof onAnimationEnd === 'function' ? onAnimationEnd : undefined)
        : name === 'onQueryResult' ? (typeof onQueryResult === 'function' ? onQueryResult : undefined)
        : name === 'onSaveResult' ? (typeof onSaveResult === 'function' ? onSaveResult : undefined)
        : (typeof onDestroy === 'function' ? onDestroy : undefined);
      callback?.(payload.argument);
      return stringify(commands);
    } finally { commands = undefined; state = undefined; }
  };
})();
`;

function evaluate(context: Awaited<typeof initialized>, code: string, filename: string) {
  deadline = Date.now() + 250;
  const handle = context.unwrapResult(context.evalCode(code, filename));
  try { return context.getString(handle); } finally { handle.dispose(); }
}

self.onmessage = async ({ data }) => {
  try {
    const context = await initialized;
    if (data.kind === 'init') {
      const properties = JSON.stringify(JSON.stringify(data.properties));
      const prefix = JSON.stringify(data.spawnPrefix);
      evaluate(context, 'const spawnPrefix = ' + prefix + ';\n' + bootstrap + '\nconst properties = Object.freeze(JSON.parse(' + properties + ', (_, value) => Array.isArray(value) ? Object.freeze(value) : value));', 'engine.js');
      evaluate(context, data.source, 'script.js');
      self.postMessage({ commands: [] });
    } else {
      const payload = JSON.stringify(JSON.stringify(data.payload));
      const output = evaluate(context, `__run(${JSON.stringify(data.name)}, JSON.parse(${payload}))`, data.name);
      if (output.length > 24_576) throw new Error('コマンド上限を超えました。');
      self.postMessage({ commands: JSON.parse(output) });
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
