import assert from 'node:assert/strict';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { loadCharacterPhysics } from '../src/character-physics.ts';
import { createSceneQueries } from '../src/scene-queries.ts';
import { createSceneAnimations } from '../src/scene-animation.ts';
import { makeCombatModel } from '../src/combat-model.ts';
import { readAsset } from '../src/archive.ts';

const node = (x, y, z, rotation = 0) => ({
  position: new Vector3(x, y, z), rotation: new Vector3(0, rotation, 0), enabled: true,
  isEnabled() { return this.enabled; },
});
const world = createSceneQueries(await loadCharacterPhysics());
try {
  const self = { id: 'self', node: node(0, 1, 0), mode: 'character', size: Vector3.One(), capsule: { radius: 0.4, height: 1.8 } };
  const wall = { id: 'wall', node: node(0, 1, 2, Math.PI / 4), mode: 'static', size: new Vector3(3, 2, 0.5), rotated: true };
  const enemy = { ...self, id: 'enemy', node: node(0, 1, 4) };
  const trigger = { id: 'sensor', node: node(0, 1, 1), mode: 'trigger', size: Vector3.One() };
  const bodies = [self, wall, enemy, trigger];
  world.sync(bodies);
  const ray = { type: 'raycast', filter: 'all', origin: [0, 1, 0], direction: [0, 0, 3], distance: 7 };
  const hit = world.query(ray, 'self')[0];
  assert.equal(hit.id, 'wall');
  assert(hit.distance > 1.5 && hit.distance < 2);
  assert.equal(hit.point[2], hit.distance);
  assert(Math.abs(hit.normal[0]) > 0.5);
  assert.equal(world.query({ ...ray, filter: 'actors' }, 'self')[0].id, 'enemy');
  const sphere = { type: 'overlapSphere', filter: 'actors', origin: [0.65, 1, 4], radius: 0.3 };
  assert.deepEqual(world.query(sphere, 'self').map(hit => hit.id), ['enemy']);
  assert.deepEqual(world.query({ ...sphere, origin: [0.9, 1, 4] }, 'self'), []);
  wall.node.enabled = false;
  world.sync(bodies);
  assert.equal(world.query(ray, 'self')[0].id, 'enemy');
  enemy.node.position.x = 4;
  world.sync(bodies);
  assert.deepEqual(world.query(ray, 'self'), []);
  assert.deepEqual(world.query({ ...ray, direction: [0, 0, 0] }, 'self'), []);
} finally { world.dispose(); }

function group(name) {
  return {
    name, isStarted: false, starts: 0, onAnimationGroupEndObservable: new Observable(),
    start() { this.isStarted = true; this.starts++; },
    stop(skip = false) { this.isStarted = false; if (!skip) this.onAnimationGroupEndObservable.notifyObservers(this); },
  };
}
const endings = [];
const manager = createSceneAnimations((id, clip) => endings.push([id, clip]));
const idle = group('Idle');
const attack = group('Attack');
const actor = node(0, 0, 0);
manager.add('actor', actor, [idle, attack]);
const request = { clip: 'Attack', loop: false, speed: 1 };
assert(manager.play('actor', { clip: 'Idle', loop: true, speed: 1 }));
assert(manager.play('actor', request));
assert(manager.play('actor', request));
assert.equal(attack.starts, 1);
assert.deepEqual(endings, []);
attack.stop();
assert.deepEqual(endings, [['actor', 'Attack']]);
manager.play('actor', request);
manager.stop('actor');
assert.deepEqual(endings, [['actor', 'Attack']]);

const model = makeCombatModel([0.1, 0.3, 0.8]);
const { asset } = await readAsset(new File([model], 'Combat.glb'));
assert.equal(asset.kind, 'model');
const jsonLength = new DataView(model.buffer).getUint32(12, true);
const gltf = JSON.parse(new TextDecoder().decode(model.subarray(20, 20 + jsonLength)));
assert.deepEqual(gltf.animations.map(clip => clip.name), ['Idle', 'Run', 'Attack', 'Hit', 'Defeat']);
console.log('Combat: exact collider queries, wall occlusion, filters, animation lifecycle and packaged clips passed.');
