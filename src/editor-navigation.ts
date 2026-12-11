import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

const flyKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);

export function attachNavigation(canvas: HTMLCanvasElement, camera: ArcRotateCamera, isTransforming: () => boolean) {
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  const keys = new Set<string>();
  let hand = false;
  const touches = new Map<number, { x: number; y: number }>();
  let touchCamera = false;
  let gesture: { pointer: number; type: 'orbit' | 'look' | 'pan'; x: number; y: number } | undefined;
  function reset() {
    if (gesture && canvas.hasPointerCapture(gesture.pointer)) canvas.releasePointerCapture(gesture.pointer);
    gesture = undefined;
    keys.clear();
    touches.clear();
    touchCamera = false;
  }
  function directions() {
    camera.getViewMatrix(true);
    const forward = camera.target.subtract(camera.position).normalize();
    const right = Vector3.Cross(Vector3.Up(), forward).normalize();
    return { forward, right, up: Vector3.Cross(forward, right).normalize() };
  }
  function pan(dx: number, dy: number) {
    const { right, up } = directions();
    const unitsPerPixel = 2 * camera.radius * Math.tan(camera.fov / 2) / Math.max(1, canvas.clientHeight);
    camera.target.addInPlace(right.scale(-dx * unitsPerPixel)).addInPlace(up.scale(dy * unitsPerPixel));
  }
  function rotate(dx: number, dy: number) {
    camera.alpha -= dx * 0.006;
    camera.beta = Math.max(0.015, Math.min(Math.PI - 0.015, camera.beta - dy * 0.006));
  }
  function touchMove(event: PointerEvent) {
    const previous = touches.get(event.pointerId);
    if (!previous || isTransforming()) return;
    const x = event.clientX;
    const y = event.clientY;
    const dx = x - previous.x;
    const dy = y - previous.y;
    if (!touchCamera && touches.size === 1 && Math.hypot(dx, dy) < 6) return;
    touchCamera = true;
    event.stopImmediatePropagation();
    touches.set(event.pointerId, { x, y });
    const other = [...touches].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(x - other.x, y - other.y);
      if (before > 1 && after > 1) camera.radius = Math.max(0.1, Math.min(500, camera.radius * before / after));
      pan(dx / 2, dy / 2);
    } else if (hand) pan(dx, dy);
    else rotate(dx, dy);
  }
  canvas.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') {
      if (isTransforming()) {
        event.stopImmediatePropagation();
      } else {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size > 1) {
          touchCamera = true;
          event.stopImmediatePropagation();
        }
      }
      return;
    }
    if (gesture || isTransforming()) return;
    const type = event.button === 2 ? 'look' : event.button === 0 && event.altKey ? 'orbit' :
      event.button === 1 || (event.button === 0 && hand) ? 'pan' : undefined;
    if (!type) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    gesture = { pointer: event.pointerId, type, x: event.clientX, y: event.clientY };
  }, { signal, capture: true });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') {
      touchMove(event);
      return;
    }
    if (gesture?.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    if (gesture.type === 'pan') {
      pan(dx, dy);
    } else {
      const look = gesture.type === 'look';
      camera.getViewMatrix(true);
      const before = camera.position.clone();
      rotate(dx, dy);
      if (look) {
        camera.getViewMatrix(true);
        camera.target.addInPlace(before.subtract(camera.position));
      }
    }
  }, { signal, capture: true });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, event => {
      if (event.pointerType === 'touch') {
        touches.delete(event.pointerId);
        if (!touches.size) requestAnimationFrame(() => { if (!touches.size) touchCamera = false; });
        return;
      }
      if (gesture?.pointer !== event.pointerId) return;
      event.stopImmediatePropagation();
      reset();
    }, { signal, capture: true });
  }
  canvas.addEventListener('contextmenu', event => event.preventDefault(), { signal });
  canvas.addEventListener('wheel', event => {
    if (gesture || isTransforming()) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    camera.radius = Math.max(0.1, Math.min(500, camera.radius * Math.exp(event.deltaY * units * 0.001)));
  }, { signal, passive: false });
  window.addEventListener('keydown', event => {
    if (gesture?.type !== 'look' || !flyKeys.has(event.code)) return;
    event.preventDefault();
    keys.add(event.code);
  }, { signal });
  window.addEventListener('keyup', event => keys.delete(event.code), { signal });
  window.addEventListener('blur', reset, { signal });
  const scene = camera.getScene();
  const observer = scene.onBeforeRenderObservable.add(() => {
    if (!keys.size) return;
    const pressed = (key: string) => Number(keys.has(key));
    const { forward, right } = directions();
    const direction = forward.scale(pressed('KeyW') - pressed('KeyS'))
      .addInPlace(right.scale(pressed('KeyD') - pressed('KeyA')));
    direction.y += pressed('KeyE') - pressed('KeyQ');
    camera.target.addInPlace(direction.normalize().scale(Math.min(scene.getEngine().getDeltaTime(), 50) * 0.008));
  });
  return {
    get active() { return gesture !== undefined || touchCamera; },
    setHand(value: boolean) { hand = value; },
    dispose() { reset(); lifetime.abort(); scene.onBeforeRenderObservable.remove(observer); },
  };
}
