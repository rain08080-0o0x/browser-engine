import type { ScriptCommand, ScriptPayload } from './script-host';
import { createScriptWasi, scriptWasiModule } from './script-wasi.ts';

import type { ScriptProperties } from './project';
const eventNames = new Set(['onSpawn', 'onStart', 'onUpdate', 'onTriggerEnter', 'onAction', 'onDestroy', 'onAnimationEnd', 'onQueryResult', 'onSaveResult']);
const memory = new WebAssembly.Memory({ initial: 2, maximum: 64 });
const decoder = new TextDecoder();
const encoder = new TextEncoder();
let instance: WebAssembly.Instance | undefined;
let properties: ScriptProperties = Object.create(null);
let payload: ScriptPayload | undefined;
let commands: ScriptCommand[] = [];
let spawnPrefix = "";
let serial = 0;
const queryFilter = (filter: number) => filter === 1 ? 'actors' : filter === 2 ? 'solids' : 'all';

const wasi = createScriptWasi(memory, text => {
  if (commands.length < 32) commands.push({ type: 'log', text });
});

function range(pointer: number, length: number, limit: number) {
  if (pointer < 0 || length < 0 || length > limit || pointer + length > memory.buffer.byteLength) {
    throw new Error('Wasmのメモリ参照が範囲外です。');
  }
  return new Uint8Array(memory.buffer, pointer, length);
}

function read(pointer: number, length: number, limit = 512) {
  return decoder.decode(range(pointer, length, limit));
}

function write(text: string, pointer: number, capacity: number) {
  const bytes = encoder.encode(text);
  if (bytes.length > capacity) return -bytes.length;
  range(pointer, bytes.length, 4096).set(bytes);
  return bytes.length;
}

function push(command: ScriptCommand) {
  if (!payload) throw new Error('コマンドはライフサイクル関数内で呼び出してください。');
  if (commands.length >= 32) throw new Error('Wasmのコマンド上限を超えました。');
  commands.push(command);
}

const engine = {
  input_pressed: (pointer: number, length: number) => Number(payload?.actions?.[read(pointer, length, 128)]?.pressed ?? false),
  input_just_pressed: (pointer: number, length: number) => Number(payload?.actions?.[read(pointer, length, 128)]?.justPressed ?? false),
  input_just_released: (pointer: number, length: number) => Number(payload?.actions?.[read(pointer, length, 128)]?.justReleased ?? false),
  input_axis: (pointer: number, length: number, axis: number) => payload?.actions?.[read(pointer, length, 128)]?.axis[axis] ?? 0,
  jump: (height: number) => push({ type: 'jump', height }),
  is_grounded: () => Number(payload?.grounded ?? false),
  set_move_velocity: (x: number, z: number) => push({ type: 'velocity', x, z }),
  set_object_velocity: (pointer: number, length: number, x: number, z: number) =>
    push({ type: 'velocity', id: read(pointer, length, 128), x, z }),
  set_rotation: (pointer: number, length: number, x: number, y: number, z: number) =>
    push({ type: 'rotation', id: read(pointer, length, 128), x, y, z }),
  play_animation: (pointer: number, length: number, clip: number, clipLen: number, loop: number, speed: number) =>
    push({ type: 'playAnimation', id: read(pointer, length, 128), clip: read(clip, clipLen, 256), loop: Boolean(loop), speed }),
  stop_animation: (pointer: number, length: number) => push({ type: 'stopAnimation', id: read(pointer, length, 128) }),
  raycast: (pointer: number, length: number, x: number, y: number, z: number,
    dx: number, dy: number, dz: number, distance: number, filter: number) =>
    push({ type: 'raycast', id: read(pointer, length, 128), origin: [x, y, z], direction: [dx, dy, dz], distance, filter: queryFilter(filter) }),
  overlap_sphere: (pointer: number, length: number, x: number, y: number, z: number, radius: number, filter: number) =>
    push({ type: 'overlapSphere', id: read(pointer, length, 128), origin: [x, y, z], radius, filter: queryFilter(filter) }),
  query_hit_count: () => payload?.hits?.length ?? 0,
  query_hit_id: (index: number, output: number, capacity: number) => write(payload?.hits?.[index]?.id ?? '', output, capacity),
  query_hit_distance: (index: number) => payload?.hits?.[index]?.distance ?? -1,
  query_hit_vector: (index: number, axis: number, normal: number) =>
    (normal ? payload?.hits?.[index]?.normal : payload?.hits?.[index]?.point)?.[axis] ?? NaN,
  save_data: (pointer: number, length: number, value: number, size: number) =>
    push({ type: 'saveData', id: read(pointer, length, 128), value: read(value, size, 4096) }),
  load_data: (pointer: number, length: number) => push({ type: 'loadData', id: read(pointer, length, 128) }),
  delete_data: (pointer: number, length: number) => push({ type: 'deleteData', id: read(pointer, length, 128) }),
  save_status: (output: number, capacity: number) => write(payload?.save?.status ?? '', output, capacity),
  save_value: (output: number, capacity: number) => write(payload?.save?.value ?? '', output, capacity),
  set_ui_value: (pointer: number, length: number, value: number) =>
    push({ type: 'uiValue', id: read(pointer, length, 128), value }),
  move: (x: number, y: number, z: number) => push({ type: 'move', x, y, z }),
  log: (pointer: number, length: number) => push({ type: 'log', text: read(pointer, length) }),
  set_text: (id: number, idLength: number, text: number, length: number) =>
    push({ type: 'text', id: read(id, idLength, 128), text: read(text, length).slice(0, 200) }),
  load_scene: (pointer: number, length: number) => push({ type: 'scene', id: read(pointer, length, 128) }),
  play_sound: (pointer: number, length: number) => push({ type: 'sound', id: read(pointer, length, 128) }),
  object_id: (output: number, capacity: number) => write(payload?.objectId ?? '', output, capacity),
  spawn: (template: number, length: number, px: number, py: number, pz: number,
    rx: number, ry: number, rz: number, sx: number, sy: number, sz: number,
    output: number, capacity: number) => {
    const id = spawnPrefix + ':' + (serial + 1);
    const written = write(id, output, capacity);
    if (written < 0) return written;
    serial++;
    push({ type: 'spawn', id, templateId: read(template, length, 512),
      transform: { position: [px, py, pz], rotation: [rx, ry, rz], scale: [sx, sy, sz] } });
    return written;
  },
  destroy: (pointer: number, length: number) => push({ type: 'destroy',
    id: length ? read(pointer, length, 512) : payload?.objectId ?? '' }),
  object_position: (pointer: number, length: number, axis: number) => {
    const id = read(pointer, length, 512);
    return payload?.positions.find(entry => entry[0] === id)?.[1][axis] ?? NaN;
  },
  set_object_position: (pointer: number, length: number, x: number, y: number, z: number) =>
    push({ type: 'setPosition', id: read(pointer, length, 512), x, y, z }),
  move_object: (pointer: number, length: number, x: number, y: number, z: number) =>
    push({ type: 'moveObject', id: read(pointer, length, 512), x, y, z }),
  position: (axis: number) => payload?.position[axis] ?? 0,
  is_pressed: (pointer: number, length: number) => Number(payload?.keys.includes(read(pointer, length, 64)) ?? false),
  property_number: (pointer: number, length: number, fallback: number) => {
    const value = properties[read(pointer, length, 256)];
    return typeof value === 'number' ? value : fallback;
  },
  property_vector: (pointer: number, length: number, axis: number, fallback: number) => {
    const value = properties[read(pointer, length, 256)];
    return Array.isArray(value) ? value[axis] ?? fallback : fallback;
  },
  property_bool: (pointer: number, length: number, fallback: number) => {
    const value = properties[read(pointer, length, 256)];
    return typeof value === 'boolean' ? Number(value) : Number(Boolean(fallback));
  },
  property_text: (name: number, length: number, output: number, capacity: number) => {
    const value = properties[read(name, length, 256)];
    return write(typeof value === 'string' ? value : '', output, capacity);
  },
  event_text: (output: number, capacity: number) =>
    write(typeof payload?.argument === 'string' ? payload.argument : '', output, capacity),
};

function forbidPrivateMemory(bytes: Uint8Array) {
  let offset = 8;
  function leb() {
    let value = 0;
    for (let shift = 0; shift < 35 && offset < bytes.length; shift += 7) {
      const byte = bytes[offset++];
      value += (byte & 127) * 2 ** shift;
      if (!(byte & 128)) return value;
    }
    throw new Error('Wasmのセクションが不正です。');
  }
  while (offset < bytes.length) {
    const section = bytes[offset++];
    const size = leb();
    const end = offset + size;
    if (end > bytes.length || (section === 5 && leb() !== 0)) {
      throw new Error('Wasmのメモリは env.memory をインポートしてください。');
    }
    offset = end;
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'init') {
      if (!(data.source instanceof Uint8Array) || data.source.length > 4 * 1024 * 1024) {
        throw new Error('Wasmの上限は4 MiBです。');
      }
      const module = await WebAssembly.compile(data.source);
      forbidPrivateMemory(data.source);
      for (const item of WebAssembly.Module.imports(module)) {
        if (item.module === 'env' && item.name === 'memory' && item.kind === 'memory') continue;
        if (item.module === 'engine' && item.kind === 'function' && Object.hasOwn(engine, item.name)) continue;
        if (item.module === scriptWasiModule && item.kind === 'function' && Object.hasOwn(wasi, item.name)) continue;
        throw new Error(`未対応のWasmインポート: ${item.module}.${item.name}`);
      }
      spawnPrefix = data.spawnPrefix;
      properties = Object.assign(Object.create(null), data.properties);
      instance = await WebAssembly.instantiate(module, { env: { memory }, engine, [scriptWasiModule]: wasi });
      if (!WebAssembly.Module.exports(module).some(entry => entry.kind === 'function' && eventNames.has(entry.name))) {
        throw new Error('onStart などのエンジン用関数をエクスポートしてください。');
      }
      const initialize = instance.exports.__wasm_call_ctors;
      if (typeof initialize === 'function') initialize();
      self.postMessage({ commands });
    } else {
      commands = [];
      payload = data.payload;
      const callback = eventNames.has(data.name) && instance?.exports[data.name];
      if (typeof callback === 'function') {
        if (data.name === 'onUpdate') callback(typeof payload?.argument === 'number' ? payload.argument : 0);
        else callback();
      }
      self.postMessage({ commands });
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    payload = undefined;
  }
};
