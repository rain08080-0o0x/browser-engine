import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { resolveColliderSize, type GameAction, type SceneNode } from './project';

const gravity = 9.81;
const contactEpsilon = 1e-6;

export function createPhysics(input: () => Vector3,
  scriptedVelocity: (id: string) => Vector3 | undefined,
  dispatch: (actions: readonly GameAction[]) => void,
  onTrigger: (trigger: string, actor: string) => void) {
  function makeBody(source: SceneNode, node: TransformNode) {
    const collider = source.components.find(component => component.type === 'collider');
    const movement = source.components.find(component => component.type === 'keyboardMovement');
    const dimensions = collider && resolveColliderSize(source, collider);
    const size = dimensions && Vector3.FromArray(dimensions);
    return {
      node, collider, movement, velocityY: 0, consumed: false,
      size, halfSize: size ? size.scale(0.5) : Vector3.Zero(),
    };
  }
  type Body = ReturnType<typeof makeBody>;
  const colliders = new Map<string, Body>();
  const actors = new Set<Body>();
  const dynamicBodies = new Map<string, Body>();
  const solids = new Set<Body>();
  const triggers = new Set<Body>();
  let contacts = new Map<Body, Set<Body>>();
  function add(source: SceneNode, node: TransformNode) {
    const body = makeBody(source, node);
    if (body.collider) colliders.set(source.id, body);
    if (body.collider?.mode === 'trigger') triggers.add(body);
    else if (body.collider && !body.collider.rotated) solids.add(body);
    if (body.collider?.mode === 'dynamic' || body.movement) actors.add(body);
    if (body.collider?.mode === 'dynamic') dynamicBodies.set(source.id, body);
    return () => {
      actors.delete(body);
      colliders.delete(source.id);
      dynamicBodies.delete(source.id);
      solids.delete(body);
      triggers.delete(body);
      contacts.delete(body);
      for (const overlaps of contacts.values()) overlaps.delete(body);
    };
  }
  const axes = ['x', 'y', 'z'] as const;
  function overlap(a: Body, b: Body) {
    return axes.every(axis => Math.abs(a.node.position[axis] - b.node.position[axis]) <
      a.halfSize[axis] + b.halfSize[axis] - contactEpsilon);
  }
  function overlapsOnAxis(actor: Body, solid: Body, axis: typeof axes[number]) {
    return Math.abs(actor.node.position[axis] - solid.node.position[axis]) <
      actor.halfSize[axis] + solid.halfSize[axis] - contactEpsilon;
  }
  function grounded(id: string) {
    const actor = dynamicBodies.get(id);
    if (!actor || !actor.node.isEnabled() || actor.velocityY > 0) return false;
    const bottom = actor.node.position.y - actor.halfSize.y;
    for (const solid of solids) {
      if (solid === actor || !solid.node.isEnabled()) continue;
      const top = solid.node.position.y + solid.halfSize.y;
      if (Math.abs(bottom - top) <= contactEpsilon &&
          overlapsOnAxis(actor, solid, 'x') && overlapsOnAxis(actor, solid, 'z')) return true;
    }
    return false;
  }
  function jump(id: string, height: number) {
    if (grounded(id)) dynamicBodies.get(id)!.velocityY = Math.sqrt(2 * gravity * height);
  }
  function step(seconds: number) {
    const direction = input();
    for (const actor of actors) {
      if (!actor.node.isEnabled() || actor.consumed || actor.collider?.mode === 'trigger') continue;
      const velocity = scriptedVelocity(actor.node.name);
      const offset = velocity ? velocity.scale(seconds) :
        actor.movement ? direction.scale(actor.movement.speed * seconds) : Vector3.Zero();
      if (actor.collider?.mode === 'dynamic') {
        const nextVelocity = Math.max(-30, actor.velocityY - gravity * seconds);
        offset.y = (actor.velocityY + nextVelocity) * 0.5 * seconds;
        actor.velocityY = nextVelocity;
      }
      if (!actor.collider) {
        actor.node.position.addInPlace(offset);
        continue;
      }
      for (const axis of axes) {
        const delta = offset[axis];
        if (!delta) continue;
        const start = actor.node.position[axis];
        let destination = start + delta;
        for (const solid of solids) {
          if (!solid.node.isEnabled() || solid === actor || !axes.every(other => other === axis || overlapsOnAxis(actor, solid, other))) continue;
          const boundary = solid.node.position[axis] -
            Math.sign(delta) * (actor.halfSize[axis] + solid.halfSize[axis]);
          if (delta > 0 && start <= boundary + contactEpsilon && destination > boundary) destination = boundary;
          if (delta < 0 && start >= boundary - contactEpsilon && destination < boundary) destination = boundary;
        }
        actor.node.position[axis] = destination;
        if (axis === 'y' && destination !== start + delta) actor.velocityY = 0;
      }
    }
    const next = new Map<Body, Set<Body>>();
    for (const trigger of triggers) {
      if (trigger.consumed || !trigger.node.isEnabled()) continue;
      const current = new Set<Body>();
      for (const actor of actors) {
        if (!actor.node.isEnabled() || !actor.collider || actor === trigger || !overlap(actor, trigger)) continue;
        current.add(actor);
        if (contacts.get(trigger)?.has(actor)) continue;
        onTrigger(trigger.node.name, actor.node.name);
        dispatch(trigger.collider?.actions ?? []);
        if (trigger.collider?.once) {
          trigger.consumed = true;
          trigger.node.setEnabled(false);
          break;
        }
      }
      next.set(trigger, current);
    }
    contacts = next;
  }
  function* bounds() {
    for (const [id, body] of colliders) {
      if (body.collider && body.size && !body.consumed && body.node.isEnabled()) {
        yield { id, node: body.node, mode: body.collider.mode, size: body.size, rotated: body.collider.rotated };
      }
    }
  }
  return { add, step, grounded, jump, bounds };
}
