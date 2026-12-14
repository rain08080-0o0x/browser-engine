import { z } from 'zod';

const id = z.string().min(1);
const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const asset = z.object({
  id, name: z.string().min(1), kind: z.enum(['model', 'image', 'audio', 'wasm']),
  mime: z.enum(['model/gltf-binary', 'image/png', 'image/jpeg', 'audio/wav', 'audio/ogg', 'application/wasm']),
  size: z.number().int().positive().max(50 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const unit = z.number().min(0).max(1);
const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('scene'), sceneId: id, minimumScore: z.number().int().nonnegative().optional() }).strict(),
  z.object({ type: z.literal('score'), amount: z.number().int().min(1).max(1000) }).strict(),
  z.object({ type: z.literal('sound'), assetId: id }).strict(),
]);
const actions = z.array(action).max(20);

const component = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('mesh'), primitive: z.enum(['box', 'ground', 'model']), assetId: id.optional(),
    animation: z.object({ clip: z.string().min(1), loop: z.boolean(), speed: z.number().positive().max(10) }).strict().optional(),
  }).strict(),
  z.object({ type: z.literal('camera'), fov: z.number().min(1).max(175).optional(),
    near: z.number().positive().optional(), far: z.number().positive().optional() }).strict(),
  z.object({ type: z.literal('light'), kind: z.enum(['ambient', 'directional']).optional(),
    color: color.optional(), intensity: z.number().min(0).max(10).optional(), shadows: z.boolean().optional() }).strict(),
  z.object({ type: z.literal('material'), color: color.optional(), textureId: id.optional(),
    roughness: unit.optional(), metallic: unit.optional(),
    castShadows: z.boolean().optional(), receiveShadows: z.boolean().optional() }).strict(),
  z.object({ type: z.literal('collider'), mode: z.enum(['static', 'dynamic', 'trigger']),
    size: vec3.refine(values => values.every(value => value > 0)),
    sizeSource: z.enum(['fixed', 'scale', 'property']).optional(),
    sizeProperty: z.string().min(1).max(64).optional(),
    once: z.boolean().optional(), actions: actions.optional() }).strict(),
  z.object({ type: z.literal('audio'), assetId: id, loop: z.boolean(), volume: unit }).strict(),
  z.object({ type: z.literal('ui'), kind: z.enum(['text', 'button', 'image']),
    text: z.string().max(200), assetId: id.optional(), left: z.number().min(0).max(100),
    top: z.number().min(0).max(100), actions: actions.optional() }).strict(),
  z.object({ type: z.literal('script'), source: z.string().max(32_768),
    language: z.enum(['javascript', 'cpp', 'csharp']).optional(), assetId: id.optional(),
    properties: z.record(z.string().max(64), z.union([z.string().max(1024), z.number().finite(), z.boolean(), vec3]))
      .refine(value => Object.keys(value).length <= 32),
  }).strict(),
  z.object({ type: z.literal('keyboardMovement'), speed: z.number().positive().max(20) }).strict(),
]);
const node = z.object({
  id,
  name: z.string().min(1),
  parentId: id.nullable(),
  transform: z.object({
    position: vec3,
    rotation: vec3,
    scale: vec3.refine(values => values.every(value => value > 0)),
  }).strict(),
  components: z.array(component),
}).strict();

const schema = z.object({
  schemaVersion: z.literal(1),
  id,
  name: z.string().min(1),
  startSceneId: id,
  assets: z.array(asset).max(1999),
  scenes: z.array(z.object({
    id, name: z.string().min(1), activeCameraId: id, nodes: z.array(node).max(500),
  }).strict()).min(1).max(100),
}).strict().superRefine((project, context) => {
  const invalid = (message: string, path: (string | number)[]) =>
    context.addIssue({ code: 'custom', message, path });
  if (!project.scenes.some(scene => scene.id === project.startSceneId)) {
    invalid('開始シーンが存在しません。', ['startSceneId']);
  }
  if (new Set(project.scenes.map(scene => scene.id)).size !== project.scenes.length) {
    invalid('シーンIDが重複しています。', ['scenes']);
  }
  const assets = new Map(project.assets.map(item => [item.id, item]));
  if (assets.size !== project.assets.length) invalid('素材IDが重複しています。', ['assets']);
  project.scenes.forEach((scene, index) => {
    const path = ['scenes', index, 'nodes'];
    const nodes = new Map(scene.nodes.map(node => [node.id, node]));
    if (nodes.size !== scene.nodes.length) invalid('ノードIDが重複しています。', path);
    if (!nodes.get(scene.activeCameraId)?.components.some(c => c.type === 'camera')) {
      invalid('有効なカメラがありません。', ['scenes', index, 'activeCameraId']);
    }
    scene.nodes.forEach((node, nodeIndex) => {
      for (const component of node.components) {
        if (component.type === 'collider' && node.parentId !== null) {
          invalid('当たり判定のあるオブジェクトはルートに配置してください。', [...path, nodeIndex, 'parentId']);
        }
        if (component.type === 'collider' && !resolveColliderSize(node, component)) {
          invalid('コライダーのサイズには、各軸が正のVector3公開変数を指定してください。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'audio' && assets.get(component.assetId)?.kind !== 'audio') {
          invalid('音声素材がありません。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'ui' && component.kind === 'image' &&
          (!component.assetId || assets.get(component.assetId)?.kind !== 'image')) {
          invalid('UIの画像素材がありません。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'collider' || component.type === 'ui') {
          for (const action of component.actions ?? []) {
            if ((action.type === 'scene' && !project.scenes.some(scene => scene.id === action.sceneId)) ||
                (action.type === 'sound' && assets.get(action.assetId)?.kind !== 'audio')) {
              invalid('アクションの参照がありません。', [...path, nodeIndex, 'components']);
            }
          }
        }
        if (component.type === 'script' && (component.language === 'csharp' || (component.language === 'cpp' && component.assetId)) &&
          (!component.assetId || assets.get(component.assetId)?.kind !== 'wasm')) {
          invalid('スクリプトのWebAssembly素材がありません。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'camera'  && (component.near ?? 0.1) >= (component.far ?? 200)) {
          invalid('カメラの遠クリップは近クリップより大きくしてください。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'material' && component.textureId && assets.get(component.textureId)?.kind !== 'image') {
          invalid('画像素材がありません。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'mesh'  && component.primitive === 'model' &&
          (!component.assetId || assets.get(component.assetId)?.kind !== 'model')) {
          invalid('モデル素材がありません。', [...path, nodeIndex, 'components']);
        }
      }
      const seen = new Set([node.id]);
      let parent = node.parentId;
      while (parent !== null) {
        const ancestor = nodes.get(parent);
        if (!ancestor || seen.has(parent)) {
          invalid('親が存在しないか、親子関係が循環しています。', [...path, nodeIndex, 'parentId']);
          break;
        }
        seen.add(parent);
        parent = ancestor.parentId;
      }
      if (new Set(node.components.map(c => c.type)).size !== node.components.length) {
        invalid('コンポーネントが重複しています。', [...path, nodeIndex, 'components']);
      }
    });
  });
});

export type Project = z.infer<typeof schema>;
export type Asset = Project['assets'][number];
export type AssetFiles = Record<string, Uint8Array<ArrayBuffer>>;
export type SceneData = Project['scenes'][number];
export type GameAction = z.infer<typeof action>;
export type SceneNode = SceneData['nodes'][number];
export type Transform = SceneNode['transform'];
export const parseProject = (value: unknown): Project => schema.parse(value);
export const startScene = (project: Project): SceneData =>
  project.scenes.find(scene => scene.id === project.startSceneId)!;
export const movableNode = (project: Project) => startScene(project).nodes.find(
  item => item.components.some(c => c.type === 'keyboardMovement'),
)!;

export type Vector3Value = z.infer<typeof vec3>;
type Script = Extract<SceneNode['components'][number], { type: 'script' }>;
export type ScriptProperties = Script['properties'];
export type Collider = Extract<SceneNode['components'][number], { type: 'collider' }>;

export function isColliderSize(value: ScriptProperties[string] | undefined): value is Vector3Value {
  return Array.isArray(value) && value.length === 3 && value.every(axis => Number.isFinite(axis) && axis > 0);
}

export function resolveColliderSize(node: SceneNode, collider: Collider): Vector3Value | undefined {
  if (collider.sizeSource === 'scale') return node.transform.scale;
  if (collider.sizeSource !== 'property') return collider.size;
  const script = node.components.find(component => component.type === 'script');
  const value = collider.sizeProperty ? script?.properties[collider.sizeProperty] : undefined;
  return isColliderSize(value) ? value : undefined;
}
