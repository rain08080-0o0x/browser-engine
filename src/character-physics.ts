import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Collider, GameAction, SceneNode } from './project';
import { resolveColliderSize } from './project.ts';
import type { InputSnapshot } from './input-config';

type Rapier = typeof import('@dimforge/rapier3d-compat');
type Component = SceneNode['components'][number];
let loading: Promise<Rapier> | undefined;
export function loadCharacterPhysics() {
  loading ??= import('@dimforge/rapier3d-compat').then(async rapier => {
    await rapier.init();
    return rapier;
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

const gravity = 9.81;
const upright = { x: 0, y: 0, z: 0, w: 1 };
const radians = Math.PI / 180;

export function createCharacterPhysics(rapier: Rapier,
  velocity: (id: string) => Vector3 | undefined,
  onTrigger: (trigger: string, actor: string) => void,
  dispatch: (actions: readonly GameAction[]) => void) {
  const world = new rapier.World({ x: 0, y: 0, z: 0 });
  const characters = new Map<string, {
    node: TransformNode; settings: Extract<Component, { type: 'characterController' }>;
    shape: InstanceType<Rapier['Capsule']>; collider: InstanceType<Rapier['Collider']>;
    controller: InstanceType<Rapier['KinematicCharacterController']>;
    grounded: boolean; motion: Vector3;
  }>();
  const boxes = new Map<number, {
    id: string; node: TransformNode; collider: InstanceType<Rapier['Collider']>; settings: Collider;
  }>();
  let contacts = new Map<string, Set<number>>();
  const probe = new rapier.Ball(0.16);
  const rotation = Quaternion.Identity();
  const solid = (collider: InstanceType<Rapier['Collider']>) => {
    const box = boxes.get(collider.handle);
    return Boolean(box && box.settings.mode === 'static' && box.node.isEnabled());
  };

  function add(source: SceneNode, node: TransformNode) {
    const settings = source.components.find(component => component.type === 'characterController');
    if (settings) {
      const half = settings.height / 2 - settings.radius;
      const shape = new rapier.Capsule(half, settings.radius);
      const collider = world.createCollider(new rapier.ColliderDesc(shape).setTranslation(node.position.x, node.position.y, node.position.z));
      const controller = world.createCharacterController(0.01);
      if (settings.stepHeight > 0) controller.enableAutostep(settings.stepHeight, 0.1, false);
      controller.setMaxSlopeClimbAngle(settings.slope * radians);
      controller.setMinSlopeSlideAngle(settings.slope * radians);
      controller.enableSnapToGround(0.12);
      characters.set(source.id, { node, settings, shape, collider, controller, grounded: false, motion: Vector3.Zero() });
      return () => {
        contacts.delete(source.id);
        characters.delete(source.id);
        world.removeCharacterController(controller);
        world.removeCollider(collider, false);
      };
    }
    const box = source.components.find(component => component.type === 'collider');
    const size = box && resolveColliderSize(source, box);
    if (!box || !size || box.mode === 'dynamic') return () => {};
    const collider = world.createCollider(rapier.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
      .setTranslation(node.position.x, node.position.y, node.position.z).setSensor(box.mode === 'trigger'));
    boxes.set(collider.handle, { id: source.id, node, collider, settings: box });
    return () => {
      boxes.delete(collider.handle);
      for (const active of contacts.values()) active.delete(collider.handle);
      world.removeCollider(collider, false);
    };
  }

  function jump(id: string, height: number) {
    const actor = characters.get(id);
    if (!actor?.grounded) return;
    actor.grounded = false;
    actor.motion.y = Math.sqrt(2 * gravity * height);
  }

  function step(seconds: number, input: InputSnapshot, yaw: number) {
    world.timestep = seconds;
    for (const box of boxes.values()) {
      box.collider.setTranslation(box.node.position);
      if (box.settings.rotated) {
        const angles = box.node.rotation;
        Quaternion.RotationYawPitchRollToRef(angles.y, angles.x, angles.z, rotation);
        box.collider.setRotation(box.node.rotationQuaternion ?? rotation);
      }
    }
    for (const actor of characters.values()) actor.collider.setTranslation(actor.node.position);
    world.step();
    const next = new Map<string, Set<number>>();
    const [side, forward] = input.Move?.axis ?? [0, 0];
    const direction = new Vector3(side * Math.cos(yaw) + forward * Math.sin(yaw), 0,
      forward * Math.cos(yaw) - side * Math.sin(yaw));
    for (const [id, actor] of characters) {
      const { node, settings, controller, motion, collider } = actor;
      if (!node.isEnabled()) continue;
      if (settings.mode === 'input' && input.Jump?.justPressed) jump(id, settings.jumpHeight);
      const desired = settings.mode === 'input' ? direction.scale(settings.speed) : velocity(id) ?? Vector3.Zero();
      const change = new Vector3(desired.x - motion.x, 0, desired.z - motion.z);
      const limit = settings.acceleration * seconds * (actor.grounded ? 1 : settings.airControl);
      const distance = change.length();
      if (distance > limit) change.scaleInPlace(limit / distance);
      motion.addInPlace(change);
      const vertical = Math.max(-30, motion.y - gravity * seconds);
      const delta = new Vector3(motion.x * seconds, (vertical + motion.y) * seconds / 2, motion.z * seconds);
      controller.computeColliderMovement(collider, delta, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, solid);
      const actual = controller.computedMovement();
      node.position.addInPlaceFromFloats(actual.x, actual.y, actual.z);
      actor.grounded = controller.computedGrounded() && delta.y <= 0;
      motion.y = actor.grounded || (delta.y > 0 && actual.y < delta.y - 0.0001) ? 0 : vertical;

      const overlaps = new Set<number>();
      world.intersectionsWithShape(node.position, upright, actor.shape, hit => {
        const box = boxes.get(hit.handle);
        if (!box?.node.isEnabled() || box.settings.mode !== 'trigger') return true;
        overlaps.add(hit.handle);
        if (!contacts.get(id)?.has(hit.handle)) {
          onTrigger(box.id, id);
          dispatch(box.settings.actions ?? []);
          if (box.settings.once) box.node.setEnabled(false);
        }
        return true;
      }, rapier.QueryFilterFlags.EXCLUDE_SOLIDS);
      next.set(id, overlaps);
    }
    contacts = next;
  }

  return {
    add, step, jump,
    has: (id: string) => characters.has(id),
    grounded: (id: string) => characters.get(id)?.grounded ?? false,
    cameraDistance(origin: Vector3, direction: Vector3, distance: number) {
      const hit = world.castShape(origin, upright, direction, probe, 0, distance, true,
        rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, solid);
      return hit ? Math.max(0.05, hit.time_of_impact - 0.04) : distance;
    },
    *bounds() {
      for (const [id, actor] of characters) {
        if (!actor.node.isEnabled()) continue;
        yield { id, node: actor.node, mode: 'character',
          capsule: { radius: actor.settings.radius, height: actor.settings.height },
          size: Vector3.One() };
      }
    },
    dispose() { world.free(); },
  };
}
