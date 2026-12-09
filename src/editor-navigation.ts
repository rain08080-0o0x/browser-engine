import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

const flyKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);

export function attachNavigation(canvas: HTMLCanvasElement, camera: ArcRotateCamera, isTransforming: () => boolean) {
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  const keys = new Set<string>();
  let hand = false;
  let gesture: { pointer: number; type: 'orbit' | 'look' | 'pan'; x: number; y: number } | undefined;
  function reset() {
    if (gesture && canvas.hasPointerCapture(gesture.pointer)) canvas.releasePointerCapture(gesture.pointer);
    gesture = undefined;
    keys.clear();
  }
  function directions() {
    camera.getViewMatrix(true);
    const forward = camera.target.subtract(camera.position).normalize();
    const right = Vector3.Cross(Vector3.Up(), forward).normalize();
    return { forward, right, up: Vector3.Cross(forward, right).normalize() };
  }
  canvas.addEventListener('pointerdown', event => {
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
    if (gesture?.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    if (gesture.type === 'pan') {
      const { right, up } = directions();
      const unitsPerPixel = 2 * camera.radius * Math.tan(camera.fov / 2) / Math.max(1, canvas.clientHeight);
      camera.target.addInPlace(right.scale(-dx * unitsPerPixel)).addInPlace(up.scale(dy * unitsPerPixel));
    } else {
      const look = gesture.type === 'look';
      camera.getViewMatrix(true);
      const before = camera.position.clone();
      camera.alpha -= dx * 0.006;
      camera.beta = Math.max(0.015, Math.min(Math.PI - 0.015, camera.beta - dy * 0.006));
      if (look) {
        camera.getViewMatrix(true);
        camera.target.addInPlace(before.subtract(camera.position));
      }
    }
  }, { signal, capture: true });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, event => {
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
    get active() { return gesture !== undefined; },
    setHand(value: boolean) { hand = value; },
    dispose() { reset(); lifetime.abort(); scene.onBeforeRenderObservable.remove(observer); },
  };
}
