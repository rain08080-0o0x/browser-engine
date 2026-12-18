import { inputActions } from './input-config.ts';
import { capturePrefabEdits, materializePrefabs, validateDefinitions } from './prefab.ts';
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
const nodeReference = z.object({ nodeId: id }).strict();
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
    rotated: z.boolean().optional(),
    sizeProperty: z.string().min(1).max(64).optional(),
    once: z.boolean().optional(), actions: actions.optional() }).strict(),
  z.object({ type: z.literal('audio'), assetId: id, loop: z.boolean(), volume: unit }).strict(),
  z.object({ type: z.literal('ui'), kind: z.enum(['text', 'button', 'image', 'meter']), value: unit.optional(),
    text: z.string().max(200), assetId: id.optional(), left: z.number().min(0).max(100),
    top: z.number().min(0).max(100), actions: actions.optional() }).strict(),
  z.object({ type: z.literal('script'), source: z.string().max(32_768),
    language: z.enum(['javascript', 'cpp', 'csharp']).optional(), assetId: id.optional(),
    properties: z.record(z.string().max(64), z.union([z.string().max(1024), z.number().finite(), z.boolean(), vec3, nodeReference]))
      .refine(value => Object.keys(value).length <= 32),
  }).strict(),
  z.object({
    type: z.literal('characterController'), mode: z.enum(['input', 'script']),
    height: z.number().min(0.1).max(20), radius: z.number().min(0.05).max(10),
    speed: z.number().min(0).max(20), acceleration: z.number().positive().max(200),
    airControl: unit, jumpHeight: z.number().positive().max(100),
    stepHeight: z.number().min(0).max(2), slope: z.number().min(1).max(89),
  }).strict(),
  z.object({
    type: z.literal('followCamera'), targetId: id, distance: z.number().min(0.2).max(100),
    height: z.number().min(-10).max(20), sensitivity: z.number().positive().max(10),
    smoothing: z.number().min(0).max(5), minPitch: z.number().min(-89).max(89),
    maxPitch: z.number().min(-89).max(89),
  }).strict(),
  z.object({ type: z.literal('keyboardMovement'), speed: z.number().positive().max(20) }).strict(),
]);
const transform = z.object({
  position: vec3,
  rotation: vec3,
  scale: vec3.refine(values => values.every(value => value > 0)),
}).strict();
const node = z.object({
  id,
  name: z.string().min(1),
  parentId: id.nullable(),
  transform,
  components: z.array(component),
}).strict();

const sceneSchema = z.object({
  id, name: z.string().min(1), activeCameraId: id, nodes: z.array(node).max(500),
}).strict();
const flatShape = {
  saveId: z.uuid().optional(),
  id, name: z.string().min(1), startSceneId: id, input: inputActions.optional(), assets: z.array(asset).max(1999),
};
const prefabDefinition = z.object({
  id, name: z.string().min(1), rootId: id, nodes: z.array(node).min(1).max(500),
}).strict();
const prefabOverride = z.object({
  templateId: id, group: z.enum(['name', 'transform', 'component', 'property']),
  componentType: z.string().optional(),
  field: id, value: z.unknown().optional(),
}).strict();
const prefabInstance = z.object({
  id, definitionId: id, sceneId: id, parentId: id.nullable(), transform,
  nodes: z.array(z.object({ templateId: id, nodeId: id }).strict()).min(1).max(500),
  overrides: z.array(prefabOverride).max(32_000),
}).strict();
const prefabBook = z.object({
  definitions: z.array(prefabDefinition).max(500),
  instances: z.array(prefabInstance).max(50_000),
}).strict();
const authorSchema = z.object({
  ...flatShape, schemaVersion: z.literal(2), prefabs: prefabBook,
  scenes: z.array(sceneSchema.extend({ nodeOrder: z.array(id).max(500) })).min(1).max(100),
}).strict();
const schema = z.object({
  ...flatShape, schemaVersion: z.literal(1),
  scenes: z.array(sceneSchema).min(1).max(100),
}).strict();
type FlatProject = z.infer<typeof schema>;

function validateProject(project: FlatProject, context: z.RefinementCtx,
  definitions: PrefabDefinition[] = []) {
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
  const collections = [
    ...project.scenes.map(scene => ({ nodes: scene.nodes, activeCameraId: scene.activeCameraId, prefab: false })),
    ...definitions.map(definition => ({ nodes: definition.nodes, activeCameraId: undefined, prefab: true })),
  ];
  collections.forEach((scene, index) => {
    const path = scene.prefab ? ['prefabs', 'definitions', index - project.scenes.length, 'nodes'] : ['scenes', index, 'nodes'];
    const nodes = new Map(scene.nodes.map(node => [node.id, node]));
    if (nodes.size !== scene.nodes.length) invalid('ノードIDが重複しています。', path);
    if (scene.activeCameraId !== undefined && !nodes.get(scene.activeCameraId)?.components.some(c => c.type === 'camera')) {
      invalid('有効なカメラがありません。', ['scenes', index, 'activeCameraId']);
    }
    scene.nodes.forEach((node, nodeIndex) => {
      for (const component of node.components) {
        if (component.type === 'collider' && node.parentId !== null) {
          invalid('当たり判定のあるオブジェクトはルートに配置してください。', [...path, nodeIndex, 'parentId']);
        }
        if (component.type === 'characterController' &&
            (node.parentId !== null || component.height < component.radius * 2 ||
            node.components.some(c => c.type === 'keyboardMovement' || c.type === 'collider'))) {
          invalid('キャラクターはルートに置き、高さを直径以上にしてください。既存の移動・コライダーとは併用できません。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'followCamera' && (component.targetId === node.id || !nodes.has(component.targetId) ||
            component.minPitch >= component.maxPitch || !node.components.some(c => c.type === 'camera'))) {
          invalid('追従カメラにはカメラ、シーン内の追従対象、有効な上下角が必要です。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'collider' && component.rotated && component.mode !== 'static') {
          invalid('回転する箱は静的コライダーに指定してください。', [...path, nodeIndex, 'components']);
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
        if (component.type === 'script' && Object.values(component.properties).some(value =>
          typeof value === 'object' && !Array.isArray(value) && !nodes.has(value.nodeId))) {
          invalid('公開変数のオブジェクト参照が見つかりません。', [...path, nodeIndex, 'components']);
        }
        if (component.type === 'script' && (component.language === 'csharp' || component.language === 'cpp') && component.assetId &&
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
}

export type PrefabDefinition = z.infer<typeof prefabDefinition>;
export type PrefabInstance = z.infer<typeof prefabInstance>;
export type PrefabOverride = z.infer<typeof prefabOverride>;
export type Project = FlatProject & { prefabs?: z.infer<typeof prefabBook> };
export type Asset = Project['assets'][number];
export type AssetFiles = Record<string, Uint8Array<ArrayBuffer>>;
export type SceneData = Project['scenes'][number];
export type GameAction = z.infer<typeof action>;
export type SceneNode = SceneData['nodes'][number];
export type Transform = SceneNode['transform'];
export function parseProject(value: unknown): Project {
  if (typeof value === 'object' && value !== null && 'schemaVersion' in value && value.schemaVersion === 2) {
    const { prefabs, scenes, ...project } = authorSchema.parse(value);
    validateDefinitions(prefabs);
    const expanded = scenes.map(({ nodeOrder, ...scene }) => {
      const nodes = materializePrefabs(scene, prefabs);
      const byId = new Map(nodes.map(node => [node.id, node]));
      if (nodeOrder.length !== nodes.length || new Set(nodeOrder).size !== nodes.length ||
          nodeOrder.some(id => !byId.has(id))) throw new Error('Prefabのノード順序が不正です。');
      return { ...scene, nodes: nodeOrder.map(id => byId.get(id)!) };
    });
    if (prefabs.instances.some(instance => !scenes.some(scene => scene.id === instance.sceneId)) ||
        new Set(prefabs.instances.map(instance => instance.id)).size !== prefabs.instances.length) {
      throw new Error('Prefabの配置先または配置IDが不正です。');
    }
    const flat = schema.superRefine((parsed, context) => validateProject(parsed, context, prefabs.definitions))
      .parse({ ...project, schemaVersion: 1, scenes: expanded });
    return { ...flat, prefabs };
  }
  return schema.superRefine((project, context) => validateProject(project, context)).parse(value);
}

export function validateEditorProject(project: Project): Project {
  if (project.prefabs) capturePrefabEdits(project);
  return parseProject(serializeProject(project));
}

export function serializeProject({ prefabs, ...project }: Project) {
  if (!prefabs && !project.input && !project.scenes.some(scene => scene.nodes.some(node => node.components.some(component =>
    component.type === 'script' && Object.values(component.properties).some(value =>
      typeof value === 'object' && !Array.isArray(value)))))) return project;
  const book = prefabs ?? { definitions: [], instances: [] };
  return {
    ...project, schemaVersion: 2, prefabs: book,
    scenes: project.scenes.map(scene => {
      const linked = new Set(book.instances.filter(instance => instance.sceneId === scene.id)
        .flatMap(instance => instance.nodes.map(entry => entry.nodeId)));
      return { ...scene, nodeOrder: scene.nodes.map(node => node.id), nodes: scene.nodes.filter(node => !linked.has(node.id)) };
    }),
  };
}

export function runtimeProject({ prefabs: _prefabs, ...project }: Project): Project {
  return {
    ...project, scenes: project.scenes.map(scene => ({
      ...scene, nodes: scene.nodes.map(node => ({
        ...node, components: node.components.map(component => component.type !== 'script' ? component : {
          ...component, properties: Object.fromEntries(Object.entries(component.properties).map(([key, value]) =>
            [key, typeof value === 'object' && !Array.isArray(value) ? value.nodeId : value])),
        }),
      })),
    })),
  };
}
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
