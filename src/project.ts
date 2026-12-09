import { z } from 'zod';

const id = z.string().min(1);
const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const component = z.discriminatedUnion('type', [
  z.object({ type: z.literal('mesh'), primitive: z.enum(['box', 'ground']) }).strict(),
  z.object({ type: z.literal('camera') }).strict(),
  z.object({ type: z.literal('light') }).strict(),
  z.object({ type: z.literal('keyboardMovement'), speed: z.number().positive().max(20) }).strict(),
]);
const node = z.object({
  id,
  name: z.string().min(1),
  parentId: z.null(),
  transform: z.object({
    position: vec3,
    rotation: vec3,
    scale: vec3.refine(values => values.every(value => value > 0)),
  }).strict(),
  components: z.array(component).min(1),
}).strict();

const schema = z.object({
  schemaVersion: z.literal(1),
  id,
  name: z.string().min(1),
  startSceneId: id,
  assets: z.tuple([]),
  scenes: z.array(z.object({
    id, name: z.string().min(1), activeCameraId: id, nodes: z.array(node).max(500),
  }).strict()).length(1),
}).strict().superRefine((project, context) => {
  const scene = project.scenes[0];
  const invalid = (message: string) => context.addIssue({ code: 'custom', message });
  if (scene.id !== project.startSceneId) invalid('開始シーンが存在しません。');
  if (new Set(scene.nodes.map(item => item.id)).size !== scene.nodes.length) invalid('ノードIDが重複しています。');
  if (!scene.nodes.some(item => item.id === scene.activeCameraId && item.components.some(c => c.type === 'camera'))) {
    invalid('有効なカメラがありません。');
  }
  const movable = scene.nodes.filter(item => item.components.some(c => c.type === 'keyboardMovement'));
  if (movable.length !== 1 || !movable[0].components.some(c => c.type === 'mesh' && c.primitive === 'box')) {
    invalid('操作対象の箱を1つ指定してください。');
  }
});

export type Project = z.infer<typeof schema>;
export const parseProject = (value: unknown): Project => schema.parse(value);
export const movableNode = (project: Project) => project.scenes[0].nodes.find(
  item => item.components.some(c => c.type === 'keyboardMovement'),
)!;
