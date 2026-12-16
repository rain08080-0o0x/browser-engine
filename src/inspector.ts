import { createComponentFields } from './component-fields';
import { createCodeDialog } from './code-dialog';
import { createColliderSettings } from './collider-inspector';
import { createVariableFields } from './script-variables';
import type { Asset, SceneNode } from './project';

type Component = SceneNode['components'][number];
type ApplyMode = 'components' | 'collider' | 'script' | 'remove-script';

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
    case 'characterController': return { type: kind, mode: 'input', height: 1.8, radius: 0.35, speed: 4,
      acceleration: 28, airControl: 0.35, jumpHeight: 0.8, stepHeight: 0.3, slope: 40 };
    case 'followCamera': return { type: kind, targetId: '', distance: 5, height: 0.6, sensitivity: 1,
      smoothing: 0.12, minPitch: -25, maxPitch: 75 };
    case 'keyboardMovement': return { type: kind, speed: 4 };
  }
}

export function renderComponents(
  panel: HTMLElement, node: SceneNode, assets: Asset[], activeCameraId: string,
  apply: (mode: ApplyMode, activate?: boolean) => void,
  options: { locked?: boolean; definition?: boolean; nodes?: SceneNode[]; scenes?: { id: string; name: string }[] } = {},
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
  let initialComponents = input.value;
  form.onsubmit = event => { event.preventDefault(); apply('components'); };
  input.oninput = () => input.setCustomValidity('');
  const typed = createComponentFields(node.components, assets, Boolean(options.locked), componentTemplate, options.scenes ?? [], options.nodes ?? []);
  form.append(typed.element);
  const json = document.createElement('div');
  json.hidden = Boolean(options.locked);
  const legacy = document.createElement('div');
  const legacyToggle = document.createElement('button');
  legacyToggle.type = 'button';
  legacyToggle.textContent = 'JSONで編集';
  legacyToggle.hidden = Boolean(options.locked);
  legacyToggle.setAttribute('aria-expanded', 'false');
  legacy.hidden = true;
  legacyToggle.onclick = () => {
    legacy.hidden = !legacy.hidden;
    legacyToggle.setAttribute('aria-expanded', String(!legacy.hidden));
  };
  legacy.append(input, json);
  form.append(legacyToggle, legacy, save);
  const select = document.createElement('select');
  select.setAttribute('aria-label', '追加するコンポーネント');
  for (const kind of ['mesh', 'camera', 'light', 'material', 'keyboardMovement', 'collider', 'audio', 'ui', 'characterController', 'followCamera'] as const) {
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
  json.append(select, add);
  if (!options.definition && node.components.some(c => c.type === 'camera') && node.id !== activeCameraId) {
    const useCamera = document.createElement('button');
    useCamera.type = 'button';
    useCamera.textContent = 'ゲームカメラに指定';
    useCamera.onclick = () => apply('components', true);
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
  const colliderSettings = collider && createColliderSettings(collider, node.transform.scale, script?.properties ?? {}, () => apply('collider'));
  if (colliderSettings) details.append(colliderSettings.form);
  details.append(form);
  const scriptDetails = document.createElement('details');
  scriptDetails.open = panel.querySelectorAll('details')[1]?.open ?? false;
  const scriptSummary = document.createElement('summary');
  scriptSummary.textContent = 'ゲームスクリプト';
  const code = document.createElement('textarea');
  code.rows = 12;
  code.spellcheck = false;
  code.setAttribute('aria-label', 'ゲームスクリプト');
  const jsExample = 'function onStart() { api.log("開始"); }';
  const cppExample = 'void onStart() {\n  engine::log("C++ で開始");\n}';
  const codeEditor = createCodeDialog(node.name, code);
  const language = document.createElement('select');
  language.setAttribute('aria-label', 'スクリプト言語');
  language.add(new Option('JavaScript', 'javascript'));
  language.add(new Option('C++（コード入力）', 'cpp'));
  language.add(new Option('C++（コンパイル済みWasm）', 'cpp-wasm'));
  language.add(new Option('C#（互換Wasmのみ）', 'csharp'));
  language.value = script?.language === 'cpp' && script.assetId ? 'cpp-wasm' : script?.language ?? 'javascript';
  const sources = {
    javascript: !script?.language || script.language === 'javascript' ? script?.source ?? jsExample : jsExample,
    cpp: script?.language === 'cpp' && (!script.assetId || (script.source && script.source !== jsExample))
      ? script.source : cppExample,
  };
  let activeSource: keyof typeof sources = language.value === 'cpp' ? 'cpp' : 'javascript';
  code.value = sources[activeSource];
  const assetPick = document.createElement('select');
  assetPick.setAttribute('aria-label', 'WebAssemblyファイル');
  assetPick.add(new Option('Wasm素材を選ぶ', ''));
  for (const asset of assets.filter(asset => asset.kind === 'wasm')) assetPick.add(new Option(asset.name, asset.id));
  if (script?.assetId) assetPick.value = script.assetId;
  const hint = document.createElement('p');
  hint.textContent = '素材から、このエンジンのABIに対応する .wasm を取り込んで選択します。';
  const fields = createVariableFields(script?.properties ?? {}, options.nodes);
  function changeLanguage() {
    const cpp = language.value === 'cpp';
    const compiled = language.value === 'cpp-wasm' || language.value === 'csharp';
    if (!compiled) {
      sources[activeSource] = code.value;
      activeSource = cpp ? 'cpp' : 'javascript';
      code.value = sources[activeSource];
    }
    hint.textContent = cpp ? '再生・ビルド時にこのブラウザでコンパイルします。最初にコンパイラを取得します。'
      : '素材から、このエンジンのABIに対応する .wasm を取り込んで選択します。';
    assetPick.hidden = !compiled;
    assetPick.required = compiled;
    codeEditor.open.hidden = compiled;
    hint.hidden = !compiled && !cpp;
  }
  language.onchange = changeLanguage;
  changeLanguage();
  const scriptForm = document.createElement('form');
  const applyScript = document.createElement('button');
  applyScript.textContent = 'スクリプトを適用';
  scriptForm.onsubmit = event => { event.preventDefault(); apply('script'); };
  scriptForm.append(language, codeEditor.open, codeEditor.dialog, assetPick, hint, fields.element, applyScript);
  if (script && !options.locked) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'スクリプトを削除';
    remove.onclick = () => apply('remove-script');
    scriptForm.append(remove);
  }
  scriptDetails.append(scriptSummary, scriptForm);
  const scriptSnapshot = () => JSON.stringify([language.value, assetPick.value, code.value, fields.snapshot()]);
  let initialScript = scriptSnapshot();
  const componentsPending = () => input.value !== initialComponents;
  const scriptPending = () => scriptSnapshot() !== initialScript;

  return {
    show(currentAssets: Asset[], currentNodes = options.nodes ?? []) {
      typed.updateAssets(currentAssets);
      typed.updateNodes(currentNodes);
      fields.updateChoices(currentNodes);
      const chosenAsset = assetPick.value;
      assetPick.length = 1;
      for (const asset of currentAssets) {
        if (asset.kind === 'wasm') assetPick.add(new Option(asset.name, asset.id));
      }
      assetPick.value = chosenAsset;
      panel.replaceChildren(details, scriptDetails);
    },
    accept(mode: ApplyMode, components: Component[]) {
      if (mode === 'components') {
        typed.accept(components);
        initialComponents = JSON.stringify(components.filter(component => component.type !== 'script'), null, 2);
        input.value = initialComponents;
      }
      else if (mode === 'collider') colliderSettings?.accept();
      else initialScript = scriptSnapshot();
    },
    hasPending: () => typed.hasPending() || componentsPending() || scriptPending() || Boolean(colliderSettings?.hasPending()),
    read(current: Component[], mode?: ApplyMode): Component[] {
      let next = current;
      let currentScript = next.find(component => component.type === 'script');
      if ((!mode || mode === 'components') && typed.hasPending()) {
        if (componentsPending()) throw new Error('型付き欄とJSONを別々に適用してください。');
        const components = typed.read();
        next = currentScript ? [...components, currentScript] : components;
      }
      if ((!mode || mode === 'components') && componentsPending()) {
        let data: unknown;
        try { data = JSON.parse(input.value); } catch { /* reported below */ }
        if (!Array.isArray(data)) {
          details.open = true;
          legacy.hidden = false;
          legacyToggle.setAttribute('aria-expanded', 'true');
          throw new Error('コンポーネントJSONを配列として入力してください。');
        }
        next = currentScript ? [...data, currentScript] : data;
      }
      if (options.locked && !currentScript && (mode === 'script' || scriptPending())) {
        throw new Error('スクリプトの追加はPrefabの定義で行ってください。');
      }
      if (mode === 'remove-script') {
        next = next.filter(component => component?.type !== 'script');
        currentScript = undefined;
      } else if (mode === 'script' || (!mode && scriptPending())) {
        scriptDetails.open = true;
        if (!scriptForm.reportValidity()) throw new Error('ゲームスクリプトと公開変数の入力を確認してください。');
        const properties = fields.read();
        if (!properties) throw new Error('公開変数の名前を確認してください。');
        const scriptLanguage = (language.value === 'cpp-wasm' ? 'cpp' : language.value) as NonNullable<typeof currentScript>['language'];
        currentScript = {
          type: 'script', language: scriptLanguage, source: code.value, properties,
          ...(assetPick.required ? { assetId: assetPick.value } : {}),
        };
        const index = next.findIndex(component => component?.type === 'script');
        next = [...next];
        if (index < 0) next.push(currentScript);
        else next[index] = currentScript;
      }
      if (colliderSettings?.hasPending() && (!mode || mode === 'collider')) {
        const index = next.findIndex(component => component?.type === 'collider');
        const component = next[index];
        if (component?.type !== 'collider') throw new Error('同時に変更したJSONにコライダーがありません。');
        next = [...next];
        next[index] = colliderSettings.read(component, currentScript?.properties ?? {});
      }
      return next;
    },
  };
}
