import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GameAction, SceneNode } from './project';

export function createPhysics(input: () => Vector3,
  scriptedVelocity: (id: string) => Vector3 | undefined,
  dispatch: (actions: readonly GameAction[]) => void,
  onTrigger: (trigger: string, actor: string) => void) {
  function makeBody(source: SceneNode, node: TransformNode) {
    const collider = source.components.find(component => component.type === 'collider');
    const movement = source.components.find(component => component.type === 'keyboardMovement');
    return {
      node, collider, movement, velocityY: 0, consumed: false,
      halfSize: collider ? Vector3.FromArray(collider.size).scaleInPlace(0.5) : Vector3.Zero(),
    };
  }
  type Body = ReturnType<typeof makeBody>;
  const actors = new Set<Body>();
  const solids = new Set<Body>();
  const triggers = new Set<Body>();
  let contacts = new Map<Body, Set<Body>>();
  function add(source: SceneNode, node: TransformNode) {
    const body = makeBody(source, node);
    if (body.collider?.mode === 'trigger') triggers.add(body);
    else if (body.collider) solids.add(body);
    if (body.collider?.mode === 'dynamic' || body.movement) actors.add(body);
    return () => {
      actors.delete(body);
      solids.delete(body);
      triggers.delete(body);
      contacts.delete(body);
      for (const overlaps of contacts.values()) overlaps.delete(body);
    };
  }
  const axes = ['x', 'y', 'z'] as const;
  function overlap(a: Body, b: Body) {
    return axes.every(axis => Math.abs(a.node.position[axis] - b.node.position[axis]) <
      a.halfSize[axis] + b.halfSize[axis] - 1e-6);
  }
  function step(seconds: number) {
    const direction = input();
    for (const actor of actors) {
      if (!actor.node.isEnabled() || actor.consumed || actor.collider?.mode === 'trigger') continue;
      const velocity = scriptedVelocity(actor.node.name);
      const offset = velocity ? velocity.scale(seconds) :
        actor.movement ? direction.scale(actor.movement.speed * seconds) : Vector3.Zero();
      if (actor.collider?.mode === 'dynamic') {
        actor.velocityY = Math.max(-30, actor.velocityY - 9.81 * seconds);
        offset.y = actor.velocityY * seconds;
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
          if (!solid.node.isEnabled() || solid === actor || !axes.every(other => other === axis ||
              Math.abs(actor.node.position[other] - solid.node.position[other]) <
                actor.halfSize[other] + solid.halfSize[other] - 1e-6)) continue;
          const boundary = solid.node.position[axis] -
            Math.sign(delta) * (actor.halfSize[axis] + solid.halfSize[axis]);
          if (delta > 0 && start <= boundary + 1e-6 && destination > boundary) destination = boundary;
          if (delta < 0 && start >= boundary - 1e-6 && destination < boundary) destination = boundary;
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
  return { add, step };
}
