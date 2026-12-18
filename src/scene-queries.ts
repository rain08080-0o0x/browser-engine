import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vector3Value } from './project';

type Rapier = typeof import('@dimforge/rapier3d-compat');
type Collider = InstanceType<Rapier['Collider']>;
export type QueryFilter = 'all' | 'actors' | 'solids';
export type SceneQuery = { origin: Vector3Value; filter: QueryFilter } & (
  { type: 'raycast'; direction: Vector3Value; distance: number } |
  { type: 'overlapSphere'; radius: number }
);
export type QueryHit = { id: string; distance: number; point?: Vector3Value; normal?: Vector3Value };
type Bounds = {
  id: string; node: TransformNode; mode: string; size: Vector3; rotated?: boolean;
  capsule?: { radius: number; height: number };
};

export function createSceneQueries(rapier: Rapier) {
  const world = new rapier.World(Vector3.Zero());
  const shapes = new Map<string, Collider>();
  const entries = new Map<number, Bounds>();
  const identity = Quaternion.Identity();
  const rotation = Quaternion.Identity();

  function sync(bounds: Iterable<Bounds>) {
    const used = new Set<string>();
    for (const body of bounds) {
      if (body.mode === 'trigger' || !body.node.isEnabled()) continue;
      used.add(body.id);
      let shape = shapes.get(body.id);
      if (!shape) {
        const capsule = body.capsule;
        const desc = capsule
          ? rapier.ColliderDesc.capsule(capsule.height / 2 - capsule.radius, capsule.radius)
          : rapier.ColliderDesc.cuboid(body.size.x / 2, body.size.y / 2, body.size.z / 2);
        shape = world.createCollider(desc);
        shapes.set(body.id, shape);
      }
      entries.set(shape.handle, body);
      shape.setTranslation(body.node.position);
      if (body.rotated) {
        const angles = body.node.rotation;
        Quaternion.RotationYawPitchRollToRef(angles.y, angles.x, angles.z, rotation);
        shape.setRotation(body.node.rotationQuaternion ?? rotation);
      }
    }
    for (const [id, shape] of shapes) {
      if (used.has(id)) continue;
      shapes.delete(id);
      entries.delete(shape.handle);
      world.removeCollider(shape, false);
    }
    world.step();
  }

  function query(request: SceneQuery, self: string): QueryHit[] {
    const origin = Vector3.FromArray(request.origin);
    const accept = (shape: Collider) => {
      const body = entries.get(shape.handle);
      return Boolean(body && body.id !== self &&
        (request.filter === 'all' || (request.filter === 'solids') === (body.mode === 'static')));
    };
    if (request.type === 'raycast') {
      const direction = Vector3.FromArray(request.direction);
      if (direction.lengthSquared() < 1e-12) return [];
      const ray = new rapier.Ray(origin, direction.normalize());
      const hit = world.castRayAndGetNormal(ray, request.distance, true, undefined, undefined, undefined, undefined, accept);
      if (!hit) return [];
      const point = ray.pointAt(hit.timeOfImpact);
      return [{ id: entries.get(hit.collider.handle)!.id, distance: hit.timeOfImpact,
        point: [point.x, point.y, point.z], normal: [hit.normal.x, hit.normal.y, hit.normal.z] }];
    }
    const hits: QueryHit[] = [];
    world.intersectionsWithShape(origin, identity, new rapier.Ball(request.radius), shape => {
      const body = entries.get(shape.handle)!;
      hits.push({ id: body.id, distance: Vector3.Distance(origin, body.node.position) });
      return true;
    }, undefined, undefined, undefined, undefined, accept);
    return hits.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id)).slice(0, 16);
  }

  return { sync, query, dispose: () => world.free() };
}
