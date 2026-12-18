import { createActionFields } from './action-fields';
import type { Asset, SceneNode } from './project';

type Component = SceneNode['components'][number];
type Kind = Exclude<Component['type'], 'script'>;
type Field = {
  key: string; label: string; type: 'text' | 'number' | 'boolean' | 'color' | 'choice' | 'asset' | 'node';
  values?: readonly string[]; assetKind?: Asset['kind']; min?: number; max?: number;
};
const number = (key: string, label: string, min?: number, max?: number): Field => ({ key, label, type: 'number', min, max });
const choice = (key: string, label: string, ...values: string[]): Field => ({ key, label, type: 'choice', values });
const asset = (key: string, label: string, assetKind: Asset['kind']): Field => ({ key, label, type: 'asset', assetKind });
const toggle = (key: string, label: string): Field => ({ key, label, type: 'boolean' });
export const componentNames: Record<Kind, string> = {
  mesh: 'メッシュ', camera: 'カメラ', light: 'ライト', material: 'マテリアル',
  collider: 'コライダー', audio: '音声', ui: 'ゲームUI', keyboardMovement: 'キーボード移動',
  characterController: 'キャラクターコントローラー', followCamera: '追従カメラ',
};
const componentFields: Record<Kind, Field[]> = {
  mesh: [choice('primitive', '形状', 'box', 'ground', 'model'), asset('assetId', 'モデル', 'model')],
  camera: [number('fov', '視野角', 1, 175), number('near', '近クリップ', 0.00001), number('far', '遠クリップ', 0.00001)],
  light: [choice('kind', 'ライトの種類', 'ambient', 'directional'), { key: 'color', label: 'ライト色', type: 'color' },
    number('intensity', '強度', 0, 10), toggle('shadows', '影を生成')],
  material: [{ key: 'color', label: '色', type: 'color' }, asset('textureId', 'テクスチャ', 'image'),
    number('roughness', '粗さ', 0, 1), number('metallic', '金属度', 0, 1), toggle('castShadows', '影を落とす'), toggle('receiveShadows', '影を受ける')],
  collider: [choice('mode', 'コライダーの種類', 'static', 'dynamic', 'trigger'), toggle('once', '一度だけ反応'), toggle('rotated', '静的コライダーを回転（キャラ用）')],
  audio: [asset('assetId', '音声素材', 'audio'), toggle('loop', 'ループ'), number('volume', '音量', 0, 1)],
  ui: [choice('kind', 'UIの種類', 'text', 'button', 'image', 'meter'), { key: 'text', label: '表示テキスト', type: 'text' },
    asset('assetId', 'UI画像', 'image'), number('left', '左 (%)', 0, 100), number('top', '上 (%)', 0, 100),
    number('value', 'ゲージ初期値 (0〜1)', 0, 1)],
  keyboardMovement: [number('speed', '移動速度', 0.00001, 20)],
  characterController: [choice('mode', '移動方式', 'input', 'script'), number('height', '高さ', 0.1, 20),
    number('radius', '半径', 0.05, 10), number('speed', '最高速度', 0, 20),
    number('acceleration', '加速度', 0.01, 200), number('airControl', '空中操作', 0, 1),
    number('jumpHeight', 'ジャンプの高さ', 0.01, 100), number('stepHeight', '段差上限', 0, 2), number('slope', '登坂角（度）', 1, 89)],
  followCamera: [{ key: 'targetId', label: '追従対象', type: 'node' }, number('distance', '追従距離', 0.2, 100),
    number('height', '注視点の高さ', -10, 20), number('sensitivity', '旋回感度', 0.01, 10),
    number('smoothing', '補間時間（秒）', 0, 5), number('minPitch', '上下角の下限（度）', -89, 89),
    number('maxPitch', '上下角の上限（度）', -89, 89)],
};

export function createComponentFields(initial: Component[], assets: Asset[], structureLocked: boolean,
  template: (kind: Kind) => Component, scenes: { id: string; name: string }[], nodes: SceneNode[]) {
  const element = document.createElement('div');
  let shown = initial.filter(component => component.type !== 'script') as Exclude<Component, { type: 'script' }>[];
  let structuralChange = false;
  let fields: { read: () => unknown; initial: unknown; kind: Kind; key: string }[] = [];
  const differs = (value: unknown, baseline: unknown) => typeof value === 'object'
    ? JSON.stringify(value) !== JSON.stringify(baseline) : !Object.is(value, baseline);
  const nodeSelectors: HTMLSelectElement[] = [];
  function nodeChoices(select: HTMLSelectElement, value: string) {
    select.replaceChildren(new Option('選択なし', ''), ...nodes.map(node => new Option(node.name, node.id)));
    select.value = value;
  }
  const assetSelectors: { select: HTMLSelectElement; kind: Asset['kind'] }[] = [];
  function choices(select: HTMLSelectElement, kind: Asset['kind'], value: string) {
    select.replaceChildren(new Option('選択なし', ''));
    for (const item of assets) if (item.kind === kind) select.add(new Option(item.name, item.id));
    select.value = value;
  }
  function read() {
    const copies = structuredClone(shown);
    for (const field of fields) {
      const value = field.read();
      if (!differs(value, field.initial)) continue;
      const component = copies.find(item => item.type === field.kind)!;
      if (value === undefined) Reflect.deleteProperty(component, field.key);
      else Reflect.set(component, field.key, value);
    }
    return copies;
  }
  function render() {
    fields = [];
    assetSelectors.length = 0;
    nodeSelectors.length = 0;
    element.replaceChildren();
    for (const component of shown) {
      const group = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = componentNames[component.type];
      group.append(legend);
      for (const field of componentFields[component.type]) {
        const label = document.createElement('label');
        label.textContent = field.label;
        const stored: unknown = Reflect.get(component, field.key);
        let get: () => unknown;
        if (field.type === 'choice' || field.type === 'asset' || field.type === 'node') {
          const select = document.createElement('select');
          if (field.type === 'choice') {
            for (const value of field.values!) select.add(new Option(value, value));
            select.value = String(stored);
          } else if (field.type === 'node') {
            nodeChoices(select, String(stored ?? ''));
            nodeSelectors.push(select);
            select.ondragover = event => {
              if (event.dataTransfer?.types.includes('application/x-browser-engine-node')) event.preventDefault();
            };
            select.ondrop = event => {
              const id = event.dataTransfer?.getData('application/x-browser-engine-node');
              if (!id || !nodes.some(node => node.id === id)) return;
              event.preventDefault();
              select.value = id;
            };
          } else {
            const kind = field.assetKind!;
            choices(select, kind, String(stored ?? ''));
            assetSelectors.push({ select, kind });
            select.ondragover = event => {
              if (event.dataTransfer?.types.includes('application/x-browser-engine-asset')) event.preventDefault();
            };
            select.ondrop = event => {
              const id = event.dataTransfer?.getData('application/x-browser-engine-asset');
              if (!id || !assets.some(item => item.id === id && item.kind === kind)) return;
              event.preventDefault();
              select.value = id;
            };
          }
          get = () => select.value || undefined;
          label.append(select);
        } else {
          const input = document.createElement('input');
          input.type = field.type === 'boolean' ? 'checkbox' : field.type === 'number' ? 'number' : 'text';
          if (field.type === 'boolean') input.checked = Boolean(stored);
          else input.value = String(stored ?? '');
          if (field.type === 'color') { input.pattern = '#[A-Fa-f0-9]{6}'; input.placeholder = '#ffffff'; }
          if (field.type === 'number') {
            input.step = 'any';
            if (field.min !== undefined) input.min = String(field.min);
            if (field.max !== undefined) input.max = String(field.max);
          }
          get = () => field.type === 'boolean' ? input.checked :
            field.type === 'number' ? input.validity.badInput ? NaN : input.value === '' ? undefined : input.valueAsNumber : input.value;
          label.append(input);
        }
        fields.push({ key: field.key, kind: component.type, read: get, initial: get() });
        group.append(label);
      }
      if (component.type === 'mesh') {
        const clip = document.createElement('input');
        clip.placeholder = 'アニメーションクリップ名';
        clip.setAttribute('aria-label', 'アニメーションクリップ名');
        clip.value = component.animation?.clip ?? '';
        const rate = document.createElement('input');
        rate.type = 'number';
        rate.step = 'any';
        rate.min = '0.00001';
        rate.max = '10';
        rate.setAttribute('aria-label', 'アニメーション速度');
        rate.value = String(component.animation?.speed ?? 1);
        const loop = document.createElement('input');
        loop.type = 'checkbox';
        loop.checked = component.animation?.loop ?? true;
        const label = document.createElement('label');
        label.append(loop, '繰り返し再生');
        const read = () => clip.value.trim()
          ? { clip: clip.value.trim(), loop: loop.checked, speed: rate.valueAsNumber } : undefined;
        fields.push({ key: 'animation', kind: component.type, read, initial: read() });
        group.append(clip, rate, label);
      }
      if (!structureLocked && (component.type === 'ui' || component.type === 'collider')) {
        const actions = createActionFields(component.actions, assets, scenes);
        fields.push({ key: 'actions', kind: component.type, read: actions.read, initial: actions.read() });
        group.append(actions.element);
      }
      if (!structureLocked) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = `${componentNames[component.type]}を削除`;
        remove.onclick = () => {
          shown = read().filter(item => item.type !== component.type);
          structuralChange = true;
          render();
        };
        group.append(remove);
      }
      element.append(group);
    }
    if (structureLocked) return;
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'コンポーネントの種類');
    for (const [kind, name] of Object.entries(componentNames)) {
      if (!shown.some(component => component.type === kind)) select.add(new Option(name, kind));
    }
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = 'コンポーネントを追加';
    add.disabled = !select.options.length;
    add.onclick = () => {
      shown = [...read(), template(select.value as Kind) as typeof shown[number]];
      structuralChange = true;
      render();
    };
    element.append(select, add);
  }
  render();
  return {
    element, read,
    hasPending: () => structuralChange || fields.some(field => differs(field.read(), field.initial)),
    accept(components: Component[]) {
      shown = components.filter(component => component.type !== 'script');
      structuralChange = false;
      render();
    },
    updateNodes(next: SceneNode[]) {
      nodes = next;
      for (const select of nodeSelectors) nodeChoices(select, select.value);
    },
    updateAssets(next: Asset[]) {
      assets = next;
      for (const { select, kind } of assetSelectors) choices(select, kind, select.value);
    },
  };
}
