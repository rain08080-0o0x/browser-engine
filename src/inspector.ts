import type { Asset, SceneNode } from './project';

type Component = SceneNode['components'][number];

export function componentTemplate(kind: Component['type']): Component {
  switch (kind) {
    case 'mesh': return { type: kind, primitive: 'box' };
    case 'camera': return { type: kind, fov: 60, near: 0.1, far: 200 };
    case 'light': return { type: kind, kind: 'directional', color: '#ffffff', intensity: 1, shadows: true };
    case 'material': return { type: kind, color: '#ffaa54', roughness: 0.8, metallic: 0, castShadows: true, receiveShadows: true };
    case 'collider': return { type: kind, mode: 'static', size: [1, 1, 1] };
    case 'audio': return { type: kind, assetId: '', loop: false, volume: 0.8 };
    case 'ui': return { type: kind, kind: 'text', text: 'Score: {score}', left: 3, top: 3 };
    case 'keyboardMovement': return { type: kind, speed: 4 };
  }
}

export function renderComponents(
  panel: HTMLElement, node: SceneNode, assets: Asset[], activeCameraId: string,
  apply: (components: unknown, activate?: boolean) => void,
) {
  const details = document.createElement('details');
  details.open = panel.querySelector('details')?.open ?? false;
  const summary = document.createElement('summary');
  summary.textContent = 'コンポーネント設定';
  details.append(summary);
  const form = document.createElement('form');
  const input = document.createElement('textarea');
  input.rows = 9;
  input.setAttribute('aria-label', 'コンポーネントJSON');
  input.value = JSON.stringify(node.components, null, 2);
  const save = document.createElement('button');
  save.textContent = '設定を適用';
  const submit = (activate = false) => {
    try {
      apply(JSON.parse(input.value), activate);
      input.setCustomValidity('');
    } catch {
      input.setCustomValidity('JSONの構文を確認してください。');
      input.reportValidity();
    }
  };
  form.onsubmit = event => { event.preventDefault(); submit(); };
  input.oninput = () => input.setCustomValidity('');
  form.append(input, save);
  const select = document.createElement('select');
  select.setAttribute('aria-label', '追加するコンポーネント');
  for (const kind of ['mesh', 'camera', 'light', 'material', 'keyboardMovement', 'collider', 'audio', 'ui'] as const) {
    if (!node.components.some(c => c.type === kind)) select.add(new Option(kind, kind));
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = '設定例を追加';
  add.disabled = !select.options.length;
  add.onclick = () => {
    try {
      const components = JSON.parse(input.value) as Component[];
      const kind = select.value as Component['type'];
      if (!components.some(c => c.type === kind)) input.value = JSON.stringify([...components, componentTemplate(kind)], null, 2);
    } catch { input.reportValidity(); }
  };
  form.append(select, add);
  if (node.components.some(c => c.type === 'camera') && node.id !== activeCameraId) {
    const useCamera = document.createElement('button');
    useCamera.type = 'button';
    useCamera.textContent = 'ゲームカメラに指定';
    useCamera.onclick = () => submit(true);
    form.append(useCamera);
  }
  if (assets.length) {
    const list = document.createElement('ul');
    for (const asset of assets) {
      const item = document.createElement('li');
      item.textContent = `${asset.name} — ${asset.id}`;
      list.append(item);
    }
    form.append(list);
  }
  details.append(form);
  panel.replaceChildren(details);
}
