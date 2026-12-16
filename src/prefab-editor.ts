import { renderComponents } from './inspector';
import { addNode, subtree } from './scene-edit';
import type { Asset, PrefabDefinition, SceneNode } from './project';
import type { InputAction } from './input-config';

export function openPrefabEditor(definition: PrefabDefinition, assets: Asset[], scenes: { id: string; name: string }[],
  save: (next: PrefabDefinition) => boolean, input?: InputAction[]) {
  const draft = structuredClone(definition);
  const scene = { id: draft.id, name: draft.name, nodes: draft.nodes, activeCameraId: '' };
  const dialog = document.createElement('dialog');
  dialog.className = 'prefab-dialog';
  dialog.setAttribute('aria-label', 'Prefabを編集');
  const heading = document.createElement('h2');
  heading.textContent = 'Prefabを編集';
  const definitionName = document.createElement('input');
  definitionName.setAttribute('aria-label', 'Prefab名');
  definitionName.value = draft.name;
  const tree = document.createElement('div');
  tree.className = 'prefab-tree';
  const editFields = document.createElement('div');
  const components = document.createElement('div');
  const error = document.createElement('p');
  error.setAttribute('role', 'status');
  const buttons = document.createElement('div');
  buttons.className = 'tools';
  const layout = document.createElement('div');
  layout.className = 'prefab-layout';
  const inspector = document.createElement('div');
  inspector.append(editFields, components);
  layout.append(tree, inspector);
  let selected = draft.rootId;
  let readFields: () => void;
  let controller: ReturnType<typeof renderComponents>;
  const current = () => scene.nodes.find(node => node.id === selected)!;

  function handle(action: () => void) {
    try { error.textContent = ''; action(); }
    catch (problem) { error.textContent = problem instanceof Error ? problem.message : String(problem); }
  }
  function button(text: string, action: () => void) {
    const result = document.createElement('button');
    result.type = 'button';
    result.textContent = text;
    result.onclick = () => handle(action);
    return result;
  }
  function collect() {
    readFields();
    const node = current();
    node.components = controller.read(node.components);
  }
  function render() {
    tree.replaceChildren();
    function branch(parentId: string | null, depth: number) {
      for (const node of scene.nodes) {
        if (node.parentId !== parentId) continue;
        const item = button(node.name, () => { collect(); selected = node.id; render(); });
        item.style.marginInlineStart = depth * 12 + 'px';
        item.setAttribute('aria-pressed', String(node.id === selected));
        tree.append(item);
        branch(node.id, depth + 1);
      }
    }
    branch(null, 0);
    const node = current();
    const name = document.createElement('input');
    name.setAttribute('aria-label', 'Prefab内のオブジェクト名');
    name.value = node.name;
    name.required = true;
    const parent = document.createElement('select');
    parent.setAttribute('aria-label', 'Prefab内の親');
    const descendants = new Set(subtree(scene, selected).map(item => item.id));
    for (const item of scene.nodes) if (!descendants.has(item.id)) parent.add(new Option(item.name, item.id));
    parent.value = node.parentId ?? '';
    parent.disabled = selected === draft.rootId;
    const ordered = scene.nodes.filter(item => item.parentId === node.parentId);
    const move = (direction: number) => {
      collect();
      const sibling = ordered[ordered.indexOf(node) + direction];
      if (sibling) {
        const a = scene.nodes.indexOf(node);
        const b = scene.nodes.indexOf(sibling);
        [scene.nodes[a], scene.nodes[b]] = [scene.nodes[b], scene.nodes[a]];
      }
      render();
    };
    const up = button('上へ', () => move(-1));
    const down = button('下へ', () => move(1));
    up.disabled = ordered[0] === node;
    down.disabled = ordered.at(-1) === node;
    const remove = button('子階層を削除', () => {
      scene.nodes = scene.nodes.filter(item => !descendants.has(item.id));
      selected = node.parentId!;
      render();
    });
    remove.disabled = selected === draft.rootId;
    const addKind = document.createElement('select');
    addKind.setAttribute('aria-label', 'Prefabに追加する種類');
    for (const [value, label] of [['empty', '空'], ['box', '箱'], ['ground', '床'], ['camera', 'カメラ'], ['light', 'ライト']]) {
      addKind.add(new Option(label, value));
    }
    const add = button('子を追加', () => {
      collect();
      if (scene.nodes.length >= 500) throw new Error('1つのPrefabは500オブジェクトまでです。');
      selected = addNode(scene, addKind.value as Parameters<typeof addNode>[1]);
      current().parentId = node.id;
      render();
    });
    const groups = document.createElement('div');
    groups.className = 'prefab-transform';
    const vectors = (['position', 'rotation', 'scale'] as const).map((field, fieldIndex) => {
      const group = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = ['位置', '回転', '拡縮'][fieldIndex];
      group.append(legend);
      const inputs = node.transform[field].map((value, axis) => {
        const input = document.createElement('input');
        input.type = 'number';
        input.step = 'any';
        input.required = true;
        input.setAttribute('aria-label', legend.textContent + ' ' + 'XYZ'[axis]);
        input.value = String(value);
        if (field === 'scale') input.min = '0.001';
        group.append(input);
        return input;
      });
      groups.append(group);
      return { field, inputs };
    });
    readFields = () => {
      if (!name.checkValidity() || !name.value.trim() || vectors.some(group => group.inputs.some(input => !input.checkValidity()))) {
        throw new Error('オブジェクト名とTransformを確認してください。');
      }
      node.name = name.value.trim();
      if (!parent.disabled) node.parentId = parent.value;
      for (const { field, inputs } of vectors) {
        node.transform[field] = [inputs[0].valueAsNumber, inputs[1].valueAsNumber, inputs[2].valueAsNumber];
      }
    };
    parent.onchange = () => handle(() => { collect(); render(); });
    editFields.replaceChildren(name, parent, up, down, remove, addKind, add, groups);
    controller = renderComponents(components, node, assets, '', mode => handle(() => {
      const next = controller.read(node.components, mode);
      controller.accept(mode, next);
      node.components = controller.read(next);
      readFields();
      render();
    }), { definition: true, nodes: scene.nodes, scenes, input: () => input });
    controller.show(assets, scene.nodes);
  }

  buttons.append(button('変更を破棄', () => dialog.close()), button('Prefabの変更を確定', () => {
    collect();
    const name = definitionName.value.trim();
    if (!name) throw new Error('Prefab名を入力してください。');
    if (save({ ...draft, name, nodes: scene.nodes })) dialog.close();
  }));
  dialog.append(heading, definitionName, layout, error, buttons);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  render();
  dialog.showModal();
}
