import assert from 'node:assert/strict';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { createCharacterPhysics, loadCharacterPhysics } from '../src/character-physics.ts';

const rapier = await loadCharacterPhysics();
const node = (x, y, z, tilt = 0) => ({
  position: new Vector3(x, y, z), rotation: new Vector3(tilt, 0, 0),
  enabled: true, isEnabled() { return this.enabled; }, setEnabled(value) { this.enabled = value; },
});
const box = (id, size, mode = 'static', rotated = false) => ({ id, components: [{ type: 'collider', size, mode, rotated }] });
const character = { id: 'player', components: [{ type: 'characterController', mode: 'input', height: 1.8, radius: 0.35,
  speed: 4, acceleration: 28, airControl: 0.35, jumpHeight: 0.8, stepHeight: 0.3, slope: 40 }] };

function trial(kind, amount = 0) {
  const triggers = [];
  const physics = createCharacterPhysics(rapier, () => undefined, (id, actor) => triggers.push([id, actor]), () => {});
  try {
    physics.add(box('floor', [40, 1, 40]), node(0, -0.5, 0));
    if (kind === 'step') physics.add(box('step', [3, amount, 1.6]), node(0, amount / 2, 3));
    if (kind === 'ramp') {
      const slope = amount * Math.PI / 180;
      physics.add(box('ramp', [3, 0.2, 3], 'static', true), node(0, Math.sin(slope) * 1.5 - 0.05, 3, -slope));
    }
    if (kind === 'ceiling') physics.add(box('ceiling', [3, 0.2, 3]), node(0, 2.2, 0));
    physics.add(box('goal', [3, 2, 1], 'trigger'), node(0, 1, 7));
    const player = node(0, 0.93, 0);
    physics.add(character, player);
    let peak = 0;
    for (let frame = 0; frame < 145; frame++) {
      physics.step(1 / 60, {
        Move: { axis: [0, kind === 'ceiling' ? 0 : 1] },
        Jump: { justPressed: (kind === 'jump' || kind === 'ceiling') && frame === 28 },
      }, 0);
      peak = Math.max(peak, player.position.y);
    }
    return { z: player.position.z, peak, grounded: physics.grounded('player'), triggers };
  } finally { physics.dispose(); }
}

const low = trial('step', 0.25);
assert(low.z > 6 && low.peak > 1.12);
assert.deepEqual(low.triggers, [['goal', 'player']]);
assert(trial('step', 0.5).z < 3);
const gentle = trial('ramp', 30);
assert(gentle.z > 6 && gentle.peak > 1.65);
assert(trial('ramp', 50).z < 4);
const jump = trial('jump');
assert(jump.peak > 1.6 && jump.grounded);
const ceiling = trial('ceiling');
assert(ceiling.peak > 1.05 && ceiling.peak < 1.22 && ceiling.grounded);

const physics = createCharacterPhysics(rapier, () => undefined, () => {}, () => {});
try {
  const wall = node(0.45, 1.5, -2);
  physics.add(box('wall', [0.7, 3, 0.2]), wall);
  physics.step(1 / 60, {}, 0);
  const focus = new Vector3(0, 1.5, 0);
  const towardCamera = new Vector3(0, 0, -1);
  assert(physics.cameraDistance(focus, towardCamera, 5) < 2, 'The sphere sweep must catch the wall edge.');
  wall.enabled = false;
  assert.equal(physics.cameraDistance(focus, towardCamera, 5), 5);
} finally { physics.dispose(); }

console.log('Character: steps, slopes, jump, ceiling, trigger and camera sweep passed.');
