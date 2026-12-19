import demo from './demo.json';
import { readAsset } from './archive';
import { makeCombatModel } from './combat-model';
import { defaultInput } from './input-config';
import { parseProject, type SceneNode, type Vector3Value } from './project';

const combatScript = `
let player;
const enemy = properties.enemy;
let hp = 100;
let enemyHp = 100;
let facing = [0, 1];
let swinging = false;
let enemyWindup = 0;
let enemyCooldown = 0;
let enemyHitTime = 0;
let playerHitTime = 0;
let playerClip = '';
let enemyClip = '';
let victories = 0;

function animate(id, clip, loop = false) {
  if (id === player) {
    if (playerClip === clip) return;
    playerClip = clip;
  } else {
    if (enemyClip === clip) return;
    enemyClip = clip;
  }
  api.playAnimation(id, clip, loop);
}

function health() {
  api.setUiValue('player-hp', hp / 100);
  api.setUiValue('enemy-hp', enemyHp / 100);
  api.setText('player-label', 'HP ' + hp + ' / 100');
  api.setText('enemy-label', '訓練用ゴーレム ' + enemyHp + ' / 100');
}

function onStart() {
  player = api.objectId;
  health();
  api.loadData('victories');
}

function onUpdate(dt) {
  if (hp <= 0 || enemyHp <= 0) return;
  enemyHitTime = Math.max(0, enemyHitTime - dt);
  playerHitTime = Math.max(0, playerHitTime - dt);
  enemyCooldown = Math.max(0, enemyCooldown - dt);
  const [x, y, z] = api.position;
  const [ex, ey, ez] = api.getPosition(enemy);
  const dx = ex - x;
  const dz = ez - z;
  const distance = Math.hypot(dx, dz);
  const [side, forward] = api.input.axis('Move');
  const [vx, vz] = api.cameraMove(side, forward);
  const length = Math.hypot(vx, vz);
  const moving = length > 0.1;
  if (moving && !swinging) {
    facing = [vx / length, vz / length];
    api.setRotation(player, 0, Math.atan2(facing[0], facing[1]) * 180 / Math.PI, 0);
  }
  const canMove = !swinging && (distance > 0.77 || dx * vx + dz * vz <= 0);
  api.setMoveVelocity(canMove ? vx * 3.6 : 0, canMove ? vz * 3.6 : 0);
  if (api.input.justPressed('Jump') && api.isGrounded()) api.jump(0.7);
  if (api.input.justPressed('Attack') && !swinging) {
    swinging = true;
    animate(player, 'Attack');
    api.setText('combat-message', '攻撃！');
  } else if (!swinging) {
    animate(player, playerHitTime > 0 ? 'Hit' : moving ? 'Run' : 'Idle', playerHitTime === 0);
  }

  if (distance > 0.02) api.setRotation(enemy, 0, Math.atan2(-dx, -dz) * 180 / Math.PI, 0);
  if (enemyWindup > 0) {
    enemyWindup -= dt;
    if (enemyWindup <= 0) {
      enemyCooldown = 1.25;
      if (distance < 1.52 && Math.abs(ey - y) < 0.8) {
        api.raycast('enemy-sight', api.position, [dx, ey - y, dz], Math.hypot(dx, ey - y, dz) + 0.1);
      }
    }
  } else if (enemyHitTime > 0) {
    animate(enemy, 'Hit');
    api.setObjectMoveVelocity(enemy, 0, 0);
  } else if (distance <= 1.35 && enemyCooldown === 0) {
    enemyWindup = 0.46;
    animate(enemy, 'Attack');
    api.setText('combat-message', 'ゴーレムが攻撃を構えた');
    api.setObjectMoveVelocity(enemy, 0, 0);
  } else {
    const chase = distance > 1.25;
    animate(enemy, chase ? 'Run' : 'Idle', true);
    api.setObjectMoveVelocity(enemy, chase ? -dx / distance * 1.9 : 0, chase ? -dz / distance * 1.9 : 0);
  }
}

function onAnimationEnd(clip) {
  if (clip !== 'Attack' || !swinging || hp <= 0 || enemyHp <= 0) return;
  const [x, y, z] = api.position;
  api.overlapSphere('swing-range', [x + facing[0] * 0.95, y, z + facing[1] * 0.95], 0.76, 'actors');
}

function onQueryResult(id) {
  if (hp <= 0 || enemyHp <= 0) return;
  if (id === 'enemy-sight' && api.queryHitId(0) === enemy) {
    hp = Math.max(0, hp - 20);
    playerHitTime = 0.24;
    health();
    api.setText('combat-message', hp ? '被弾 −20' : '敗北。「再挑戦」でやり直せます');
    if (!hp) {
      animate(player, 'Defeat');
      api.setMoveVelocity(0, 0);
      api.setObjectMoveVelocity(enemy, 0, 0);
    }
  } else if (id === 'swing-range') {
    if (api.queryHitId(0) !== enemy) {
      swinging = false;
      api.setText('combat-message', '空振り');
      return;
    }
    const origin = api.position;
    const target = api.getPosition(enemy);
    const direction = target.map((value, axis) => value - origin[axis]);
    api.raycast('swing-sight', origin, direction, Math.hypot(...direction) + 0.1);
  } else if (id === 'swing-sight') {
    swinging = false;
    if (api.queryHitId(0) !== enemy) {
      api.setText('combat-message', '障害物に阻まれた');
      return;
    }
    enemyHp = Math.max(0, enemyHp - 34);
    enemyHitTime = 0.24;
    enemyWindup = 0;
    enemyCooldown = Math.max(enemyCooldown, 0.5);
    health();
    api.setText('combat-message', enemyHp ? '命中 −34' : '撃破！');
    api.setObjectMoveVelocity(enemy, 0, 0);
    if (!enemyHp) {
      animate(enemy, 'Defeat');
      api.setMoveVelocity(0, 0);
      victories++;
      api.setText('victories', '勝利数 ' + victories);
      api.saveData('victories', String(victories));
    }
  }
}

function onSaveResult(key) {
  if (key === 'victories' && api.saveStatus() === 'loaded') {
    victories = Math.max(0, Math.min(999999, Number.parseInt(api.saveValue(), 10) || 0));
    api.setText('victories', '勝利数 ' + victories);
  }
}

function onAction(id) {
  if (id === 'combat-restart') api.loadScene('main');
}
`;

export async function createCombatCourse() {
  const project = parseProject(demo);
  project.id = 'combat-course';
  project.name = '戦闘サンプル';
  project.input = [...defaultInput, { name: 'Attack', type: 'button',
    bindings: [{ device: 'key', code: 'KeyF' }, { device: 'pad', index: 2 }, { device: 'touch', control: 'attack' }] }];
  const blue = await readAsset(new File([makeCombatModel([0.12, 0.38, 0.72])], 'Fighter.glb'));
  const orange = await readAsset(new File([makeCombatModel([0.76, 0.23, 0.10])], 'Golem.glb'));
  project.assets = [blue.asset, orange.asset];
  const scene = project.scenes[0];
  const actor = scene.nodes.find(node => node.id === 'actor')!;
  actor.name = 'プレイヤー';
  actor.transform.position = [0, 0.93, -5];
  actor.transform.scale = [1, 1, 1];
  const fighter = (assetId: string): SceneNode['components'] => [
    { type: 'mesh', primitive: 'model', assetId, animation: { clip: 'Idle', loop: true, speed: 1 } },
    { type: 'characterController', mode: 'script', radius: 0.36, height: 1.8, speed: 4, acceleration: 40,
      airControl: 0.4, jumpHeight: 0.7, stepHeight: 0.30, slope: 40 },
  ];
  actor.components = [...fighter(blue.asset.id),
    { type: 'script', source: combatScript, properties: { enemy: { nodeId: 'combat-enemy' } } }];
  function add(id: string, name: string, position: Vector3Value, components: SceneNode['components'],
    scale: Vector3Value = [1, 1, 1]) {
    scene.nodes.push({ id, name, parentId: null, transform: { position, rotation: [0, 0, 0], scale }, components });
  }
  add('combat-enemy', '訓練用ゴーレム', [0, 0.93, 2.7], fighter(orange.asset.id));
  const camera = scene.nodes.find(node => node.id === scene.activeCameraId)!;
  camera.transform.position = [0, 4.3, -10.4];
  camera.components.push({ type: 'followCamera', targetId: actor.id, distance: 6.4, height: 0.7,
    sensitivity: 1, smoothing: 0.12, minPitch: 5, maxPitch: 75 });
  const ground = scene.nodes.find(node => node.id === 'ground')!;
  ground.transform.position = [0, -0.25, 0];
  ground.transform.scale = [19, 0.5, 19];
  ground.components = [{ type: 'mesh', primitive: 'box' }, { type: 'material', color: '#384957' },
    { type: 'collider', mode: 'static', size: [19, 0.5, 19] }];
  function wall(id: string, position: Vector3Value, scale: Vector3Value) {
    add(id, '石壁', position, [{ type: 'mesh', primitive: 'box' }, { type: 'material', color: '#64737f' },
      { type: 'collider', mode: 'static', size: scale }], scale);
  }
  wall('wall-north', [0, 1, 9.25], [19, 2, 0.5]);
  wall('wall-south', [0, 1, -9.25], [19, 2, 0.5]);
  wall('wall-west', [-9.25, 1, 0], [0.5, 2, 18]);
  wall('wall-east', [9.25, 1, 0], [0.5, 2, 18]);
  wall('cover-west', [-3, 0.65, -0.3], [1.6, 1.3, 1.8]);
  wall('cover-east', [3, 0.65, -0.3], [1.6, 1.3, 1.8]);

  function widget(id: string, kind: 'text' | 'meter' | 'button', text: string, left: number, top: number) {
    add(id, text, [0, 0, 0], [{ type: 'ui', kind, text, left, top, ...(kind === 'meter' ? { value: 1 } : {}) }]);
  }
  widget('player-label', 'text', 'HP 100 / 100', 4, 3);
  widget('player-hp', 'meter', 'プレイヤーHP', 4, 8);
  widget('enemy-label', 'text', '訓練用ゴーレム 100 / 100', 56, 3);
  widget('enemy-hp', 'meter', 'ゴーレムHP', 56, 8);
  widget('combat-message', 'text', '移動 WASD · 攻撃 F · ジャンプ Space', 4, 16);
  widget('victories', 'text', '勝利数 0', 4, 22);
  widget('combat-restart', 'button', '再挑戦', 4, 29);
  return { project: parseProject(project), files: { [blue.asset.sha256]: blue.bytes, [orange.asset.sha256]: orange.bytes } };
}
