import { z } from 'zod';

const axis = z.number().finite().min(-100).max(100);
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const id = z.string().min(1).max(128);
const command = z.discriminatedUnion('type', [
  z.object({ type: z.literal('velocity'), x: z.number().min(-20).max(20), z: z.number().min(-20).max(20) }),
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
]);
const commands = z.array(command).max(32);
export type ScriptCommand = z.infer<typeof command>;
type EventName = 'onStart' | 'onUpdate' | 'onAction' | 'onTriggerEnter' | 'onDestroy';
export type ScriptPayload = {
  position: number[];
  positions: Array<[string, number[]]>;
  keys: string[];
  argument?: string | number;
};

export function createScriptHost(
  source: string | Uint8Array<ArrayBuffer>, properties: Record<string, string | number | boolean>,
  apply: (command: ScriptCommand) => void, diagnostic: (message: string) => void,
) {
  const worker = typeof source === 'string'
    ? new Worker(new URL('./script-worker.ts', import.meta.url), { type: 'module' })
    : new Worker(new URL('./wasm-script-worker.ts', import.meta.url), { type: 'module' });
  const events: Array<{ name: EventName; payload: () => ScriptPayload }> = [];
  let inFlight = true;
  let finished = false;
  let disposing = false;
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
    timer = setTimeout(() => fail('実行がタイムアウトしました。'), 500);
    worker.postMessage({ kind: 'event', name: event.name, payload: event.payload() });
  }
  worker.onerror = event => fail(event.message || 'Workerを起動できません。');
  worker.onmessage = ({ data }) => {
    if (finished) return;
    clearTimeout(timer);
    inFlight = false;
    if (typeof data?.error === 'string') { fail(data.error.slice(0, 512)); return; }
    const result = commands.safeParse(data?.commands);
    if (!result.success) { fail('不正なゲームコマンドが返されました。'); return; }
    if (!disposing) for (const item of result.data) apply(item);
    if (disposing && !events.length) close();
    else pump();
  };
  worker.postMessage({ kind: 'init', source, properties });
  return {
    event(name: EventName, payload: () => ScriptPayload) {
      if (finished || disposing || events.length >= 16) return;
      if (name === 'onUpdate' && (inFlight || events.length)) return;
      events.push({ name, payload });
      pump();
    },
    dispose(payload: ScriptPayload) {
      if (finished || disposing) return;
      disposing = true;
      events.length = 0;
      events.push({ name: 'onDestroy', payload: () => payload });
      clearTimeout(timer);
      timer = setTimeout(close, 250);
      if (!inFlight) pump();
    },
  };
}
