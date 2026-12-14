import { createCodeDialog } from './code-dialog';
import { createColliderSettings } from './collider-inspector';
import { createVariableFields } from './script-variables';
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
    case 'script': return { type: kind, source: 'function onStart() { api.log("開始"); }', properties: {} };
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
  const script = node.components.find(component => component.type === 'script');
  input.value = JSON.stringify(node.components.filter(component => component.type !== 'script'), null, 2);
  const save = document.createElement('button');
  save.textContent = '設定を適用';
  const submit = (activate = false) => {
    try {
      const components: unknown = JSON.parse(input.value);
      if (!Array.isArray(components)) throw new Error();
      apply(script ? [...components, script] : components, activate);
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
  const collider = node.components.find(component => component.type === 'collider');
  if (collider) {
    details.append(createColliderSettings(collider, node.transform.scale, script?.properties ?? {},
      next => apply(node.components.map(component => component === collider ? next : component))));
  }
  details.append(form);
  const scriptDetails = document.createElement('details');
  scriptDetails.open = panel.querySelectorAll('details')[1]?.open ?? false;
  const scriptSummary = document.createElement('summary');
  scriptSummary.textContent = 'ゲームスクリプト';
  const code = document.createElement('textarea');
  code.rows = 12;
  code.spellcheck = false;
  code.setAttribute('aria-label', 'ゲームスクリプト');
  code.value = script?.source ?? 'function onStart() { api.log("開始"); }';
  const codeEditor = createCodeDialog(node.name, code);
  const language = document.createElement('select');
  language.setAttribute('aria-label', 'スクリプト言語');
  language.add(new Option('JavaScript', 'javascript'));
  language.add(new Option('C++（コンパイル済みWasm）', 'cpp'));
  language.add(new Option('C#（互換Wasmのみ）', 'csharp'));
  language.value = script?.language ?? 'javascript';
  const assetPick = document.createElement('select');
  assetPick.setAttribute('aria-label', 'WebAssemblyファイル');
  assetPick.add(new Option('Wasm素材を選ぶ', ''));
  for (const asset of assets.filter(asset => asset.kind === 'wasm')) assetPick.add(new Option(asset.name, asset.id));
  if (script?.assetId) assetPick.value = script.assetId;
  const hint = document.createElement('p');
  hint.textContent = '素材から、このエンジンのABIに対応する .wasm を取り込んで選択します。';
  const fields = createVariableFields(script?.properties ?? {});
  function changeLanguage() {
    const compiled = language.value !== 'javascript';
    assetPick.hidden = !compiled;
    assetPick.required = compiled;
    codeEditor.open.hidden = compiled;
    hint.hidden = !compiled;
  }
  language.onchange = changeLanguage;
  changeLanguage();
  const scriptForm = document.createElement('form');
  const applyScript = document.createElement('button');
  applyScript.textContent = 'スクリプトを適用';
  scriptForm.onsubmit = event => {
    event.preventDefault();
    const properties = fields.read();
    if (!properties) return;
    const compiled = language.value !== 'javascript';
    apply([...node.components.filter(component => component.type !== 'script'), {
      type: 'script', language: language.value, source: code.value, properties,
      ...(compiled ? { assetId: assetPick.value } : {}),
    }]);
  };
  scriptForm.append(language, codeEditor.open, codeEditor.dialog, assetPick, hint, fields.element, applyScript);
  if (script) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'スクリプトを削除';
    remove.onclick = () => apply(node.components.filter(component => component.type !== 'script'));
    scriptForm.append(remove);
  }
  scriptDetails.append(scriptSummary, scriptForm);
  panel.replaceChildren(details, scriptDetails);
}
