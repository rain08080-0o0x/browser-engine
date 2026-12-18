import type { PrefabDefinition, PrefabInstance, PrefabOverride, Project, SceneData, SceneNode } from './project.ts';
import { subtree } from './scene-edit.ts';

type Book = NonNullable<Project['prefabs']>;
type Component = SceneNode['components'][number];
const fieldsByType: Record<Component['type'], readonly string[]> = {
  mesh: ['primitive', 'assetId', 'animation'],
  camera: ['fov', 'near', 'far'],
  light: ['kind', 'color', 'intensity', 'shadows'],
  material: ['color', 'textureId', 'roughness', 'metallic', 'castShadows', 'receiveShadows'],
  collider: ['mode', 'size', 'sizeSource', 'sizeProperty', 'once', 'rotated'],
  audio: ['assetId', 'loop', 'volume'],
  ui: ['kind', 'text', 'assetId', 'left', 'top', 'value'],
  script: ['source', 'language', 'assetId'],
  keyboardMovement: ['speed'],
  characterController: ['mode', 'height', 'radius', 'speed', 'acceleration', 'airControl', 'jumpHeight', 'stepHeight', 'slope'],
  followCamera: ['targetId', 'distance', 'height', 'sensitivity', 'smoothing', 'minPitch', 'maxPitch'],
};
const transformFields = ['position', 'rotation', 'scale'] as const;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const keyOf = (change: PrefabOverride) => JSON.stringify([change.templateId, change.group, change.componentType, change.field]);

function remapReferences(node: SceneNode, ids: Map<string, string>, requireLocal = false) {
  for (const component of node.components) {
    if (component.type === 'followCamera') {
      const id = ids.get(component.targetId);
      if (!id && requireLocal) throw new Error('Prefabの追従対象はPrefab内から選択してください。');
      if (id) component.targetId = id;
    }
    if (component.type !== 'script') continue;
    for (const value of Object.values(component.properties)) {
      if (typeof value !== 'object' || Array.isArray(value)) continue;
      const id = ids.get(value.nodeId);
      if (!id && requireLocal) throw new Error('Prefabの公開変数は、Prefab内のオブジェクトを参照してください。');
      if (id) value.nodeId = id;
    }
  }
}

export function validateDefinitions(book: Book) {
  if (new Set(book.definitions.map(definition => definition.id)).size !== book.definitions.length) {
    throw new Error('Prefab定義のIDが重複しています。');
  }
  for (const definition of book.definitions) {
    const roots = definition.nodes.filter(node => node.parentId === null);
    if (roots.length !== 1 || roots[0].id !== definition.rootId) throw new Error('Prefabのルートが不正です。');
  }
}

function overrideTarget(node: SceneNode | undefined, change: PrefabOverride, root: boolean) {
  if (!node) return;
  if (change.group === 'name' && change.field === 'name') return node;
  if (change.group === 'transform' && !root && transformFields.some(field => field === change.field)) return node.transform;
  if (change.group === 'property') return node.components.find(component => component.type === 'script')?.properties;
  if (change.group === 'component') {
    const component = node.components.find(component => component.type === change.componentType);
    if (component && fieldsByType[component.type].includes(change.field)) return component;
  }
}

function expand(definition: PrefabDefinition, instance: PrefabInstance) {
  const ids = new Map(instance.nodes.map(entry => [entry.templateId, entry.nodeId]));
  if (ids.size !== instance.nodes.length || ids.size !== definition.nodes.length ||
      definition.nodes.some(node => !ids.has(node.id))) throw new Error('PrefabのノードID対応が不正です。');
  const nodes = new Map(definition.nodes.map(template => {
    const node = structuredClone(template);
    node.id = ids.get(template.id)!;
    node.parentId = template.parentId ? ids.get(template.parentId)! : instance.parentId;
    if (template.id === definition.rootId) node.transform = structuredClone(instance.transform);
    remapReferences(node, ids, true);
    return [template.id, node];
  }));
  const keys = new Set<string>();
  for (const change of instance.overrides) {
    const key = keyOf(change);
    const target = overrideTarget(nodes.get(change.templateId), change, change.templateId === definition.rootId);
    if (!target || keys.has(key)) throw new Error('Prefabの上書き先が不正です。');
    keys.add(key);
    if (change.value === undefined) Reflect.deleteProperty(target, change.field);
    else Object.defineProperty(target, change.field, {
      value: structuredClone(change.value), enumerable: true, writable: true, configurable: true,
    });
  }
  return nodes;
}

export function materializePrefabs(scene: SceneData, book: Book) {
  const placed = [...scene.nodes];
  const ordinaryIds = new Set(scene.nodes.map(node => node.id));
  const definitions = new Map(book.definitions.map(def => [def.id, def]));
  for (const instance of book.instances) {
    if (instance.sceneId !== scene.id) continue;
    const definition = definitions.get(instance.definitionId);
    if (!definition) throw new Error('Prefab定義が見つかりません。');
    if (instance.parentId !== null && !ordinaryIds.has(instance.parentId)) {
      throw new Error('Prefabの親には、通常のオブジェクトを選んでください。');
    }
    if (placed.length + definition.nodes.length > 500) throw new Error('Prefabを含め1シーンは500オブジェクトまでです。');
    placed.push(...expand(definition, instance).values());
  }
  for (const node of scene.nodes) {
    if (node.parentId !== null && !ordinaryIds.has(node.parentId)) {
      throw new Error('Prefabの子階層を編集するにはリンクを解除してください。');
    }
  }
  return placed;
}

export function findPrefab(project: Project, sceneId: string, nodeId: string) {
  for (const instance of project.prefabs?.instances ?? []) {
    if (instance.sceneId !== sceneId) continue;
    const entry = instance.nodes.find(item => item.nodeId === nodeId);
    if (!entry) continue;
    const definition = project.prefabs!.definitions.find(item => item.id === instance.definitionId)!;
    return { instance, definition, templateId: entry.templateId, isRoot: entry.templateId === definition.rootId };
  }
}

function addProjection(scene: SceneData, definition: PrefabDefinition, instance: PrefabInstance) {
  const nodes = [...expand(definition, instance).values()];
  const previous = new Set(instance.nodes.map(entry => entry.nodeId));
  const index = scene.nodes.findIndex(node => previous.has(node.id));
  const replacements = new Map(nodes.map(node => [node.id, node]));
  scene.nodes = scene.nodes.map(node => {
    const replacement = replacements.get(node.id);
    if (!replacement) return node;
    replacements.delete(node.id);
    return replacement;
  });
  scene.nodes.splice(index < 0 ? scene.nodes.length : index + previous.size, 0, ...replacements.values());
}

export function registerPrefab(project: Project, scene: SceneData, nodeId: string, name: string) {
  const branch = subtree(scene, nodeId);
  if (branch.some(node => findPrefab(project, scene.id, node.id))) throw new Error('登録する階層からPrefabのリンクを解除してください。');
  const root = branch.find(node => node.id === nodeId)!;
  const definition = { id: crypto.randomUUID(), rootId: nodeId, name, nodes: structuredClone(branch) };
  definition.nodes.find(node => node.id === nodeId)!.parentId = null;
  const book = project.prefabs ??= { definitions: [], instances: [] };
  book.definitions.push(definition);
  book.instances.push({
    id: crypto.randomUUID(), definitionId: definition.id, sceneId: scene.id, parentId: root.parentId,
    transform: structuredClone(root.transform), nodes: branch.map(node => ({ templateId: node.id, nodeId: node.id })),
    overrides: [],
  });
}

export function placePrefab(project: Project, scene: SceneData, definitionId: string, parentId: string | null,
  original?: PrefabInstance) {
  const definition = project.prefabs!.definitions.find(item => item.id === definitionId)!;
  const root = definition.nodes.find(item => item.id === definition.rootId)!;
  const nodes = definition.nodes.map(node => ({ templateId: node.id, nodeId: crypto.randomUUID() }));
  const instance = {
    id: crypto.randomUUID(), definitionId, sceneId: scene.id, parentId, nodes,
    transform: structuredClone(original?.transform ?? root.transform),
    overrides: structuredClone(original?.overrides ?? []),
  };
  if (original) {
    const ids = new Map(original.nodes.map(entry => [entry.nodeId, nodes.find(node => node.templateId === entry.templateId)!.nodeId]));
    for (const change of instance.overrides) {
      if (change.componentType === 'followCamera' && change.field === 'targetId' && typeof change.value === 'string') {
        change.value = ids.get(change.value) ?? change.value;
      }
      if (change.group === 'property' && typeof change.value === 'object' && change.value !== null && 'nodeId' in change.value) {
        change.value.nodeId = ids.get(String(change.value.nodeId)) ?? change.value.nodeId;
      }
    }
  }
  project.prefabs!.instances.push(instance);
  addProjection(scene, definition, instance);
  return nodes.find(node => node.templateId === definition.rootId)!.nodeId;
}

export function detachPrefab(project: Project, instanceId: string) {
  project.prefabs!.instances = project.prefabs!.instances.filter(instance => instance.id !== instanceId);
}

function differences(expected: SceneNode, edited: SceneNode, templateId: string, isRoot: boolean) {
  const changes: PrefabOverride[] = [];
  const record = (group: PrefabOverride['group'], field: string, from: unknown, value: unknown, type?: string) => {
    if (!same(from, value)) changes.push({ templateId, group, field, value, ...(type ? { componentType: type } : {}) });
  };
  record('name', 'name', expected.name, edited.name);
  if (!isRoot) for (const field of transformFields) record('transform', field, expected.transform[field], edited.transform[field]);
  if (edited.components.length !== expected.components.length ||
      expected.components.some(component => !edited.components.some(item => item.type === component.type))) {
    throw new Error('コンポーネントの追加・削除はPrefabの定義で行ってください。');
  }
  for (const component of expected.components) {
    const next = edited.components.find(item => item.type === component.type)!;
    for (const field of fieldsByType[component.type]) {
      record('component', field, Reflect.get(component, field), Reflect.get(next, field), component.type);
    }
    if ('actions' in component || 'actions' in next) {
      if (!same(Reflect.get(component, 'actions'), Reflect.get(next, 'actions'))) {
        throw new Error('アクションの変更はPrefabの定義で行ってください。');
      }
    }
    if (component.type === 'script' && next.type === 'script') {
      for (const field of new Set([...Object.keys(component.properties), ...Object.keys(next.properties)])) {
        record('property', field, Object.hasOwn(component.properties, field) ? component.properties[field] : undefined,
          Object.hasOwn(next.properties, field) ? next.properties[field] : undefined);
      }
    }
  }
  return changes;
}

export function capturePrefabEdits(project: Project) {
  const book = project.prefabs;
  if (!book) return;
  const scenes = new Map(project.scenes.map(scene => [scene.id, new Map(scene.nodes.map(node => [node.id, node]))]));
  const definitions = new Map(book.definitions.map(def => [def.id, def]));
  book.instances = book.instances.filter(instance => {
    const nodes = scenes.get(instance.sceneId)!;
    if (instance.nodes.every(entry => !nodes.has(entry.nodeId))) return false;
    const definition = definitions.get(instance.definitionId)!;
    const root = nodes.get(instance.nodes.find(entry => entry.templateId === definition.rootId)!.nodeId);
    if (!root) throw new Error('Prefabの子階層を編集するにはリンクを解除してください。');
    instance.transform = structuredClone(root.transform);
    instance.parentId = root.parentId;
    const baseline = expand(definition, { ...instance, overrides: [] });
    const previous = expand(definition, instance);
    const overrides: PrefabOverride[] = [];
    for (const entry of instance.nodes) {
      const actual = nodes.get(entry.nodeId);
      const base = baseline.get(entry.templateId)!;
      const was = previous.get(entry.templateId)!;
      if (!actual || actual.parentId !== base.parentId) throw new Error('Prefabの子階層を編集するにはリンクを解除してください。');
      const changes = differences(was, actual, entry.templateId, entry.templateId === definition.rootId);
      const changed = new Set(changes.map(keyOf));
      overrides.push(...instance.overrides.filter(change => change.templateId === entry.templateId && !changed.has(keyOf(change))));
      const fromBase = new Set(differences(base, actual, entry.templateId, entry.templateId === definition.rootId).map(keyOf));
      overrides.push(...changes.filter(change => fromBase.has(keyOf(change))));
    }
    instance.overrides = overrides;
    return true;
  });
}

export function resetPrefabOverrides(project: Project, scene: SceneData, instanceId: string, change?: PrefabOverride) {
  const instance = project.prefabs!.instances.find(item => item.id === instanceId)!;
  const definition = project.prefabs!.definitions.find(item => item.id === instance.definitionId)!;
  instance.overrides = change ? instance.overrides.filter(item => keyOf(item) !== keyOf(change)) : [];
  addProjection(scene, definition, instance);
}

export function discardedOverrides(project: Project, definition: PrefabDefinition) {
  const templates = new Map(definition.nodes.map(node => [node.id, node]));
  return project.prefabs!.instances.filter(instance => instance.definitionId === definition.id).flatMap(instance =>
    instance.overrides.filter(change => !overrideTarget(templates.get(change.templateId), change, change.templateId === definition.rootId))
      .map(change => ({ instance, change })));
}

export function updatePrefab(project: Project, definition: PrefabDefinition) {
  const book = project.prefabs!;
  const old = book.definitions.find(item => item.id === definition.id)!;
  const discarded = new Set(discardedOverrides(project, definition).map(entry => entry.change));
  const wanted = new Set(definition.nodes.map(node => node.id));
  book.definitions = book.definitions.map(item => item.id === definition.id ? definition : item);
  for (const instance of book.instances) {
    if (instance.definitionId !== definition.id) continue;
    const scene = project.scenes.find(item => item.id === instance.sceneId)!;
    const oldIds = new Set(instance.nodes.map(entry => entry.nodeId));
    const first = scene.nodes.findIndex(node => oldIds.has(node.id));
    const previous = new Map(instance.nodes.map(entry => [entry.templateId, entry.nodeId]));
    instance.nodes = definition.nodes.map(template => ({ templateId: template.id, nodeId: previous.get(template.id) ?? crypto.randomUUID() }));
    instance.overrides = instance.overrides.filter(change => !discarded.has(change));
    if (old.nodes.some(node => !wanted.has(node.id))) {
      const deleted = new Set([...previous].filter(([id]) => !wanted.has(id)).map(([, id]) => id));
      scene.nodes = scene.nodes.filter(node => !deleted.has(node.id));
    }
    const newNodes = [...expand(definition, instance).values()];
    const others = scene.nodes.filter(node => !oldIds.has(node.id));
    others.splice(first, 0, ...newNodes);
    scene.nodes = others;
  }
}
