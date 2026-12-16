import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { SceneNode } from './project';

type Settings = Extract<SceneNode['components'][number], { type: 'followCamera' }>;
const radians = Math.PI / 180;

export function createFollowCamera(camera: FreeCamera, authored: TransformNode, settings: Settings,
  findTarget: () => TransformNode | undefined, warn: () => void) {
  let yaw = authored.rotation.y;
  let pitch = 0.3;
  const position = authored.getAbsolutePosition().clone();
  const target = findTarget();
  if (target) {
    const delta = target.getAbsolutePosition().subtract(position).addInPlaceFromFloats(0, settings.height, 0);
    if (delta.lengthSquared() > 0.0001) {
      yaw = Math.atan2(delta.x, delta.z);
      pitch = -Math.atan2(delta.y, Math.hypot(delta.x, delta.z));
    }
  }
  let distance = settings.distance;
  let warned = false;
  const focus = Vector3.Zero();
  const lastTarget = Vector3.Zero();
  const targetPoint = Vector3.Zero();
  let initialized = false;
  camera.parent = null;
  camera.position.copyFrom(position);
  return {
    get yaw() { return yaw; },
    look([x, y]: [number, number]) {
      yaw = (yaw + x * settings.sensitivity) % (2 * Math.PI);
      pitch = Math.max(settings.minPitch * radians, Math.min(settings.maxPitch * radians, pitch + y * settings.sensitivity));
    },
    update(seconds: number, sweep: (origin: Vector3, direction: Vector3, length: number) => number) {
      const node = findTarget();
      if (!node?.isEnabled()) {
        if (!warned) { warn(); warned = true; }
        initialized = false;
        return;
      }
      warned = false;
      targetPoint.copyFrom(node.getAbsolutePosition()).addInPlaceFromFloats(0, settings.height, 0);
      const blend = settings.smoothing ? 1 - Math.exp(-seconds / settings.smoothing) : 1;
      if (!initialized || Vector3.DistanceSquared(lastTarget, targetPoint) > 4) {
        focus.copyFrom(targetPoint);
        distance = settings.distance;
      } else Vector3.LerpToRef(focus, targetPoint, blend, focus);
      initialized = true;
      lastTarget.copyFrom(targetPoint);
      const horizontal = Math.cos(pitch);
      const direction = new Vector3(-Math.sin(yaw) * horizontal, Math.sin(pitch), -Math.cos(yaw) * horizontal);
      // Sweep from the actual target. A smoothed focus could still be on the far side of a wall.
      const wanted = sweep(targetPoint, direction, settings.distance);
      distance = wanted < distance ? wanted : distance + (wanted - distance) * blend;
      camera.position.copyFrom(targetPoint).addInPlace(direction.scale(distance));
      camera.setTarget(focus);
    },
  };
}
