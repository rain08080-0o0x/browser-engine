export const touchGameplay = new URLSearchParams(location.search).get('touch') === '1' ||
  matchMedia('(pointer: coarse)').matches;

export function createTouchControls(root: HTMLElement, activate: () => void, changed: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const keys = new Set<string>();
  const controls = new Set<string>();
  let axis: [number, number] = [0, 0];
  const active = new Map<HTMLElement, { pointer: number; keys: string[] }>();
  const move = root.querySelector<HTMLElement>('[data-stick]')!;
  const thumb = move.firstElementChild as HTMLElement;

  function refresh() {
    keys.clear();
    controls.clear();
    for (const [control] of active) if (control.dataset.touchAction) controls.add(control.dataset.touchAction);
    for (const input of active.values()) {
      for (const key of input.keys) keys.add(key);
    }
    changed();
  }

  function reset() {
    for (const [control, input] of active) {
      control.removeAttribute('data-held');
      if (control.hasPointerCapture(input.pointer)) control.releasePointerCapture(input.pointer);
    }
    active.clear();
    thumb.style.transform = '';
    axis = [0, 0];
    keys.clear();
    controls.clear();
  }

  function updateStick(event: PointerEvent) {
    const input = active.get(move);
    if (input?.pointer !== event.pointerId) return;
    const bounds = move.getBoundingClientRect();
    const x = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2);
    const y = (event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2);
    const length = Math.hypot(x, y);
    const scale = 34 / Math.max(1, length);
    thumb.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
    const strength = Math.max(0, Math.min(1, (length - 0.18) / 0.82));
    axis = length ? [x * strength / length, -y * strength / length] : [0, 0];
    input.keys = [];
    if (length > 0.25) {
      if (Math.abs(x) >= length * 0.4) input.keys.push(x > 0 ? 'KeyD' : 'KeyA');
      if (Math.abs(y) >= length * 0.4) input.keys.push(y > 0 ? 'KeyS' : 'KeyW');
    }
    refresh();
  }

  for (const control of root.querySelectorAll<HTMLElement>('[data-stick], [data-key]')) {
    control.addEventListener('pointerdown', event => {
      if (event.button !== 0 || active.has(control)) return;
      event.preventDefault();
      activate();
      control.setPointerCapture(event.pointerId);
      control.setAttribute('data-held', '');
      const key = control.dataset.key;
      active.set(control, { pointer: event.pointerId, keys: key ? [key] : [] });
      if (control === move) updateStick(event);
      else refresh();
    }, { signal });
    const release = (event: PointerEvent) => {
      if (active.get(control)?.pointer !== event.pointerId) return;
      active.delete(control);
      control.removeAttribute('data-held');
      if (control === move) { thumb.style.transform = ''; axis = [0, 0]; }
      refresh();
    };
    control.addEventListener('pointerup', release, { signal });
    control.addEventListener('pointercancel', release, { signal });
    control.addEventListener('lostpointercapture', release, { signal });
  }
  move.addEventListener('pointermove', updateStick, { signal });

  return {
    keys, controls, get axis() { return axis; },
    reset,
    show(playing: boolean, attack = false) {
      root.hidden = !playing || !touchGameplay;
      root.querySelector<HTMLElement>('[data-touch-action="attack"]')!.hidden = !attack;
    },
    dispose() { reset(); root.hidden = true; controller.abort(); },
  };
}
