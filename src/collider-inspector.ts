import { isColliderSize, type Collider, type ScriptProperties, type Vector3Value } from './project';

export function createColliderSettings(
  collider: Collider, scale: Vector3Value, properties: ScriptProperties,
  apply: () => void,
) {
  const form = document.createElement('form');
  const group = document.createElement('fieldset');
  const title = document.createElement('legend');
  title.textContent = 'コライダーのサイズ';
  const source = document.createElement('select');
  for (const [name, value] of [['固定値', 'fixed'], ['Transformの拡縮', 'scale'], ['公開変数（Vector3）', 'property']]) {
    source.add(new Option(name, value));
  }
  source.value = collider.sizeSource ?? 'fixed';
  const sourceLabel = document.createElement('label');
  sourceLabel.textContent = '参照元';
  sourceLabel.append(source);
  const property = document.createElement('select');
  property.add(new Option('Vector3を選択', ''));
  for (const [name, value] of Object.entries(properties)) {
    if (isColliderSize(value)) property.add(new Option(name, name));
  }
  property.value = collider.sizeProperty ?? '';
  const propertyLabel = document.createElement('label');
  propertyLabel.textContent = '公開変数名';
  propertyLabel.append(property);
  const dimensions = document.createElement('div');
  dimensions.className = 'collider-dimensions';
  const axes = ['X', 'Y', 'Z'].map((axis, index) => {
    const label = document.createElement('label');
    label.textContent = axis;
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.min = '0';
    input.value = String(collider.size[index]);
    input.required = true;
    label.append(input);
    dimensions.append(label);
    return input;
  });
  const hint = document.createElement('p');
  const save = document.createElement('button');
  save.textContent = 'コライダーのサイズを適用';
  function update() {
    const fixed = source.value === 'fixed';
    const bound = source.value === 'property';
    propertyLabel.hidden = !bound;
    property.disabled = !bound;
    property.required = bound;
    dimensions.hidden = !fixed;
    for (const input of axes) input.disabled = !fixed;
    const value = bound ? properties[property.value] : scale;
    hint.textContent = fixed ? '' : isColliderSize(value)
      ? `参照サイズ: ${value.join(' × ')}`
      : 'このオブジェクトに、各軸が正のVector3公開変数を追加してください。';
    hint.hidden = fixed;
  }
  source.onchange = update;
  property.onchange = update;
  update();
  function snapshot() {
    return JSON.stringify([source.value, property.value, ...axes.map(axis => axis.value)]);
  }
  let initial = snapshot();
  function read(current: Collider, pendingProperties: ScriptProperties): Collider {
    const sizeSource = source.value as NonNullable<Collider['sizeSource']>;
    const size: Vector3Value = sizeSource === 'fixed'
      ? [axes[0].valueAsNumber, axes[1].valueAsNumber, axes[2].valueAsNumber]
      : current.size;
    if ((sizeSource === 'fixed' && !isColliderSize(size)) ||
        (sizeSource === 'property' && !isColliderSize(pendingProperties[property.value]))) {
      throw new Error('コライダーには各軸が正のサイズ、または正のVector3公開変数を指定してください。');
    }
    const { sizeProperty: _previous, ...rest } = current;
    return { ...rest, size, sizeSource, ...(sizeSource === 'property' ? { sizeProperty: property.value } : {}) };
  }
  form.onsubmit = event => { event.preventDefault(); apply(); };
  group.append(title, sourceLabel, propertyLabel, dimensions, hint, save);
  form.append(group);
  return { form, read, accept: () => { initial = snapshot(); }, hasPending: () => snapshot() !== initial };
}
