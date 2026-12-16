import demo from './demo.json';
import { parseProject, type SceneNode, type Vector3Value } from './project';

export function createCharacterCourse() {
  const project = parseProject(demo);
  project.id = 'character-course';
  project.name = '三人称コース';
  const scene = project.scenes[0];
  const actor = scene.nodes.find(node => node.id === 'actor')!;
  actor.name = 'プレイヤー';
  actor.transform.position = [0, 0.93, -8];
  actor.transform.scale = [0.7, 1.8, 0.7];
  actor.components = [
    { type: 'mesh', primitive: 'box' },
    { type: 'material', color: '#68a2ff' },
    {
      type: 'characterController',
      mode: 'script',
      height: 1.8,
      radius: 0.35,
      speed: 4,
      acceleration: 28,
      airControl: 0.35,
      jumpHeight: 0.8,
      stepHeight: 0.3,
      slope: 40,
    },
    {
      type: 'script',
      properties: {
        speed: 4,
        jumpHeight: 0.8,
        cameraId: { nodeId: scene.activeCameraId },
      },
      source: `
function onUpdate() {
  // 入力取得（スティック／WASD）
  let [side, forward] = api.input.axis('Move');
  if (side === 0 && forward === 0) {
    side = Number(api.isPressed('KeyD') || api.isPressed('ArrowRight'))
         - Number(api.isPressed('KeyA') || api.isPressed('ArrowLeft'));
    forward = Number(api.isPressed('KeyW') || api.isPressed('ArrowUp'))
            - Number(api.isPressed('KeyS') || api.isPressed('ArrowDown'));
  }

  // カメラからプレイヤーへの水平ベクトルを基準に移動方向を計算
  let fx = 0;
  let fz = 1;
  const pos = api.position;
  const camPos = api.getPosition(properties.cameraId);
  if (pos && camPos) {
    const dx = pos[0] - camPos[0];
    const dz = pos[2] - camPos[2];
    const dist = Math.hypot(dx, dz);
    if (dist > 0.001) {
      fx = dx / dist;
      fz = dz / dist;
    }
  }

  // 右方向ベクトルは (fz, -fx)
  let vx = side * fz + forward * fx;
  let vz = forward * fz - side * fx;
  const length = Math.max(1, Math.hypot(vx, vz));
  const speed = Math.max(0, Math.min(20, properties.speed));
  api.setMoveVelocity((vx / length) * speed, (vz / length) * speed);

  // ジャンプ
  if (api.input.justPressed('Jump') && api.isGrounded()) {
    api.jump(properties.jumpHeight);
  }
}

function onTriggerEnter(id) {
  if (id === 'course-goal') {
    api.setText('instructions', 'コースクリア！');
  }
}
`,
    },
  ];

  const camera = scene.nodes.find(node => node.id === scene.activeCameraId)!;
  camera.transform.position = [0, 3, -13];
  camera.components.push({
    type: 'followCamera',
    targetId: actor.id,
    distance: 5,
    height: 0.6,
    sensitivity: 1,
    smoothing: 0.12,
    minPitch: -20,
    maxPitch: 75,
  });

  const ground = scene.nodes.find(node => node.id === 'ground')!;
  ground.transform.position = [0, -0.25, 0];
  ground.transform.scale = [24, 0.5, 24];
  ground.components = [
    { type: 'mesh', primitive: 'box' },
    { type: 'material', color: '#38655a' },
    { type: 'collider', mode: 'static', size: [24, 0.5, 24] },
  ];

  function box(
    id: string,
    name: string,
    position: Vector3Value,
    scale: Vector3Value,
    color: string,
    rotation: Vector3Value = [0, 0, 0],
  ) {
    const node: SceneNode = {
      id,
      name,
      parentId: null,
      transform: { position, rotation, scale },
      components: [
        { type: 'mesh', primitive: 'box' },
        { type: 'material', color },
        {
          type: 'collider',
          mode: 'static',
          size: scale,
          ...(rotation.some(value => value !== 0) ? { rotated: true } : {}),
        },
      ],
    };
    scene.nodes.push(node);
  }

  box('low-step', '低い段差', [0, 0.125, -5], [2.2, 0.25, 1.4], '#e1a054');
  box('high-step', '高い段差', [3, 0.25, -5], [2.2, 0.5, 1.4], '#be765b');
  box('ramp', '30度の坂', [0, 0.62, -1.1], [2.4, 0.22, 3], '#b99960', [-30, 0, 0]);
  box('steep-ramp', '50度の坂', [-3, 0.95, -1.1], [2, 0.22, 3], '#be765b', [-50, 0, 0]);
  box('left-wall', '左の壁', [-1.55, 1.25, 4], [0.4, 2.5, 4], '#677d99');
  box('right-wall', '右の壁', [1.55, 1.25, 4], [0.4, 2.5, 4], '#677d99');

  const widget = (id: string, components: SceneNode['components']) =>
    scene.nodes.push({
      id,
      name: id,
      parentId: null,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      components,
    });

  widget('instructions', [
    {
      type: 'ui',
      kind: 'text',
      text: '移動 WASD／スティック · 視点 ドラッグ／右スティック · ジャンプ Space／A',
      left: 4,
      top: 4,
    },
  ]);
  widget('course-goal', [
    { type: 'collider', mode: 'trigger', size: [3, 3, 1], once: true },
    { type: 'mesh', primitive: 'box' },
    { type: 'material', color: '#efd578' },
  ]);

  const goal = scene.nodes.at(-1)!;
  goal.transform.position = [0, 0.15, 8];
  goal.transform.scale = [2.5, 0.3, 0.8];

  return parseProject(project);
}
