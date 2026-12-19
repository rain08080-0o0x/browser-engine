import type { InputSnapshot } from './input-config';
import type { ScriptProperties } from './project';
import type { QueryHit } from './scene-queries';
import type { SaveResult } from './game-saves';
import JavaScriptWorker from './script-worker.ts?worker&inline';
import WasmWorker from './wasm-script-worker.ts?worker&inline';
import { z } from 'zod';

const axis = z.number().finite().min(-100).max(100);
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const id = z.string().min(1).max(128);
const position = z.tuple([coordinate, coordinate, coordinate]);
const dimension = z.number().finite().positive().max(1000);
const filter = z.enum(['all', 'actors', 'solids']);
const transform = z.object({
  position, rotation: position, scale: z.tuple([dimension, dimension, dimension]),
}).strict();
const command = z.discriminatedUnion('type', [
  z.object({ type: z.literal('spawn'), id, templateId: id, transform }),
  z.object({ type: z.literal('destroy'), id }),
  z.object({ type: z.literal('jump'), height: z.number().positive().max(100) }),
  z.object({ type: z.literal('velocity'), id: id.optional(), x: z.number().min(-20).max(20), z: z.number().min(-20).max(20) }),
  z.object({ type: z.literal('rotation'), id, x: coordinate, y: coordinate, z: coordinate }),
  z.object({ type: z.literal('playAnimation'), id, clip: z.string().min(1).max(256), loop: z.boolean(), speed: z.number().positive().max(10) }),
  z.object({ type: z.literal('stopAnimation'), id }),
  z.object({ type: z.literal('raycast'), id, origin: position, direction: position, distance: dimension, filter }),
  z.object({ type: z.literal('overlapSphere'), id, origin: position, radius: dimension, filter }),
  z.object({ type: z.literal('setPosition'), id, x: coordinate, y: coordinate, z: coordinate }),
  z.object({ type: z.literal('moveObject'), id, x: axis, y: axis, z: axis }),
  z.object({ type: z.literal('move'), x: axis, y: axis, z: axis }),
  z.object({ type: z.literal('log'), text: z.string().max(512) }),
  z.object({ type: z.literal('scene'), id }),
  z.object({ type: z.literal('sound'), id }),
  z.object({ type: z.literal('addUi'), id, kind: z.enum(['text', 'button', 'image']),
    text: z.string().max(200), left: z.number().min(0).max(100), top: z.number().min(0).max(100), assetId: id.optional() }),
  z.object({ type: z.literal('enabled'), id, enabled: z.boolean() }),
  z.object({ type: z.literal('text'), id, text: z.string().max(200) }),
  z.object({ type: z.literal('uiValue'), id, value: z.number().min(0).max(1) }),
  z.object({ type: z.literal('saveData'), id, value: z.string().max(4096) }),
  z.object({ type: z.literal('loadData'), id }),
  z.object({ type: z.literal('deleteData'), id }),
]);
const commands = z.array(command).max(32);
export type ScriptCommand = z.infer<typeof command>;
type EventName = 'onSpawn' | 'onStart' | 'onUpdate' | 'onAction' | 'onTriggerEnter' | 'onDestroy' |
  'onAnimationEnd' | 'onQueryResult' | 'onSaveResult';
export type ScriptPayload = {
  objectId: string;
  grounded: boolean;
  position: number[];
  positions: Array<[string, number[]]>;
  keys: string[];
  actions?: InputSnapshot;
  cameraForward?: [number, number];
  argument?: string | number;
  hits?: QueryHit[];
  save?: SaveResult;
};

export function createScriptHost(
  source: string | Uint8Array<ArrayBuffer>, properties: ScriptProperties,
  apply: (command: ScriptCommand) => void, diagnostic: (message: string) => void,
) {
  const worker = typeof source === 'string'
    ? new JavaScriptWorker()
    : new WasmWorker();
  const events: Array<{ name: EventName; payload: () => ScriptPayload }> = [];
  let inFlight = true;
  let finished = false;
  let disposing = false;
  let destroyEffects = false;
  let active: EventName | undefined;
  const spawnPrefix = crypto.randomUUID();
  let timer = setTimeout(() => fail('初期化がタイムアウトしました。'), 5000);

  function close() {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    worker.terminate();
    events.length = 0;
  }
  function fail(message: string) {
    if (!disposing) diagnostic(message);
    close();
  }
  function pump() {
    if (finished || inFlight) return;
    const event = events.shift();
    if (!event) return;
    inFlight = true;
    active = event.name;
    clearTimeout(timer);
    timer = setTimeout(() => fail('実行がタイムアウトしました。'), 500);
    worker.postMessage({ kind: 'event', name: event.name, payload: event.payload() });
  }
  worker.onerror = event => fail(event.message ||
    'ゲームスクリプトを読み込めません。編集内容を保存し、最新版へ再読み込みしてから再生してください。');
  worker.onmessage = ({ data }) => {
    if (finished) return;
    clearTimeout(timer);
    const destroying = active === 'onDestroy';
    if (typeof data?.error === 'string') { fail(data.error.slice(0, 512)); return; }
    const result = commands.safeParse(data?.commands);
    if (!result.success) { fail('不正なゲームコマンドが返されました。'); return; }
    // Remain in flight until the whole reply is handled: a command may request its own destruction.
    const initializing = active === 'onSpawn' || active === 'onStart';
    if (!disposing || (destroyEffects && (destroying || initializing))) {
      for (const item of result.data) apply(item);
    }
    inFlight = false;
    if (destroying) close();
    else pump();
  };
  worker.postMessage({ kind: 'init', source, properties, spawnPrefix });
  return {
    get idle() { return finished || (!inFlight && events.length === 0); },
    cancel(message: string) { fail(message); },
    event(name: EventName, payload: () => ScriptPayload, step = false) {
      if (finished || disposing || events.length >= 16) return;
      if (!step && name === 'onUpdate' && (inFlight || events.length)) return;
      events.push({ name, payload });
      pump();
    },
    dispose(payload: ScriptPayload, effects = false) {
      if (finished || disposing) return;
      disposing = true;
      destroyEffects = effects;
      const initialization = effects ? events.filter(event => event.name === 'onSpawn' || event.name === 'onStart') : [];
      events.length = 0;
      for (const event of initialization) events.push({ name: event.name, payload: () => payload });
      events.push({ name: 'onDestroy', payload: () => payload });
      clearTimeout(timer);
      timer = setTimeout(close, 250);
      if (!inFlight) pump();
    },
  };
}
