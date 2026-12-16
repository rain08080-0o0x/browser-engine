import { defaultInput, type InputAction, type InputSnapshot } from './input-config';

type Axis = [number, number];
type Touch = { axis: Axis; controls: ReadonlySet<string> };
const zero = (): Axis => [0, 0];
function normalize(x: number, y: number): Axis {
  const length = Math.max(1, Math.hypot(x, y));
  return [x / length, y / length];
}
function stick(x: number, y: number): Axis {
  const length = Math.hypot(x, y);
  if (length <= 0.18) return zero();
  const magnitude = (Math.min(1, length) - 0.18) / 0.82;
  return [x / length * magnitude, y / length * magnitude];
}

export function createGameInput(canvas: HTMLCanvasElement, keys: ReadonlySet<string>, touch: () => Touch) {
  const controller = new AbortController();
  const { signal } = controller;
  let actions = defaultInput;
  let enabled = false;
  let drag: { id: number; pointer: 'mouse' | 'touch'; x: number; y: number } | undefined;
  const deltas = { mouse: zero(), touch: zero() };
  const buttons = new Map<string, { pressed: boolean; justPressed: boolean; justReleased: boolean }>();

  function pad() {
    if (!enabled || !document.hasFocus() || !navigator.getGamepads) return undefined;
    try {
      return Array.from(navigator.getGamepads()).find(item => item?.connected && item.mapping === 'standard') ?? undefined;
    } catch { return undefined; }
  }

  function syncButtons(gamepad = pad()) {
    const controls = touch().controls;
    for (const action of actions) {
      if (action.type !== 'button') continue;
      const previous = buttons.get(action.name) ?? { pressed: false, justPressed: false, justReleased: false };
      const pressed = action.bindings.some(binding => {
        switch (binding.device) {
          case 'key': return keys.has(binding.code);
          case 'touch': return controls.has(binding.control);
          case 'pad': return gamepad?.buttons[binding.index]?.pressed ?? false;
        }
      });
      buttons.set(action.name, {
        pressed,
        justPressed: previous.justPressed || pressed && !previous.pressed,
        justReleased: previous.justReleased || !pressed && previous.pressed,
      });
    }
  }

  function cancelDrag() {
    const active = drag;
    drag = undefined;
    if (active && canvas.hasPointerCapture(active.id)) canvas.releasePointerCapture(active.id);
  }
  function reset() {
    buttons.clear();
    cancelDrag();
    deltas.mouse = zero();
    deltas.touch = zero();
  }
  canvas.addEventListener('pointerdown', event => {
    if (!enabled || drag || event.button !== 0) return;
    drag = { id: event.pointerId, pointer: event.pointerType === 'touch' ? 'touch' : 'mouse', x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  }, { signal });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const delta = deltas[drag.pointer];
    delta[0] += event.clientX - drag.x;
    delta[1] += event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
  }, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, event => {
      if (drag?.id !== event.pointerId) return;
      if (type === 'pointercancel') deltas[drag.pointer] = zero();
      cancelDrag();
    }, { signal });
  }

  return {
    configure(value: InputAction[] | undefined, playing: boolean) {
      actions = value ?? defaultInput;
      enabled = playing;
      reset();
    },
    reset, syncButtons,
    take(seconds: number): InputSnapshot {
      const gamepad = pad();
      syncButtons(gamepad);
      const touchAxis = touch().axis;
      const result: InputSnapshot = Object.create(null);
      for (const action of actions) {
        let axis = zero();
        if (action.type === 'axis2') {
          for (const binding of action.bindings) {
            let value: Axis;
            switch (binding.device) {
              case 'keys': value = normalize(Number(keys.has(binding.right)) - Number(keys.has(binding.left)),
                Number(keys.has(binding.up)) - Number(keys.has(binding.down))); break;
              case 'touchStick': value = touchAxis; break;
              case 'stick': value = stick(gamepad?.axes[binding.x] ?? 0,
                (gamepad?.axes[binding.y] ?? 0) * (binding.invertY ? -1 : 1)); break;
              case 'drag': value = normalize(deltas[binding.pointer][0] * (binding.sensitivity ?? 0.007),
                deltas[binding.pointer][1] * (binding.sensitivity ?? 0.007)); break;
            }
            if (action.name === 'Look' && binding.device !== 'drag') value = [value[0] * seconds * 2.5, value[1] * seconds * 2.5];
            if (Math.hypot(...value) > Math.hypot(...axis)) axis = value;
          }
        }
        const state = buttons.get(action.name) ?? { pressed: false, justPressed: false, justReleased: false };
        result[action.name] = { ...state, axis };
        if (action.type === 'button') buttons.set(action.name, { ...state, justPressed: false, justReleased: false });
      }
      deltas.mouse = zero();
      deltas.touch = zero();
      return result;
    },
    dispose() { reset(); controller.abort(); },
  };
}

export function mergeInput(previous: InputSnapshot | undefined, current: InputSnapshot): InputSnapshot {
  if (!previous) return current;
  return Object.fromEntries(Object.entries(current).map(([key, state]) => [key, {
    ...state, justPressed: state.justPressed || (previous[key]?.justPressed ?? false),
    justReleased: state.justReleased || (previous[key]?.justReleased ?? false),
  }]));
}
