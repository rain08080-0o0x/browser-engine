import type { ScriptProperties } from './project';

type Variable = ScriptProperties[string];
type Kind = 'string' | 'number' | 'boolean' | 'vector3' | 'node';
type NodeChoice = { id: string; name: string };

export function createVariableFields(initial: ScriptProperties, nodeChoices: NodeChoice[] = []) {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'script-variables';
  const legend = document.createElement('legend');
  legend.textContent = '公開変数';
  const rows = document.createElement('div');
  const entries: Array<{ name: HTMLInputElement; kind: HTMLSelectElement; value: HTMLInputElement; axes: HTMLInputElement[]; nodeSelect: HTMLSelectElement; setChoices: (choices: NodeChoice[], selected: string) => void }> = [];
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = '変数を追加';

  function append(nameText: string, initialValue: Variable) {
    const row = document.createElement('div');
    row.className = 'script-variable';
    const name = document.createElement('input');
    name.setAttribute('aria-label', '変数名');
    name.placeholder = '変数名';
    name.maxLength = 64;
    name.required = true;
    name.value = nameText;
    const kind = document.createElement('select');
    kind.setAttribute('aria-label', '変数の型');
    for (const [label, value] of [['文字列', 'string'], ['数値', 'number'], ['真偽値', 'boolean'], ['Vector3', 'vector3'], ['オブジェクト参照', 'node']]) {
      kind.add(new Option(label, value));
    }
    kind.value = Array.isArray(initialValue) ? 'vector3' : typeof initialValue === 'object' ? 'node' : typeof initialValue;
    const value = document.createElement('input');
    value.setAttribute('aria-label', '変数の値');
    value.placeholder = '値';
    value.step = 'any';
    value.maxLength = 1024;
    const nodeSelect = document.createElement('select');
    nodeSelect.setAttribute('aria-label', '参照オブジェクト');
    function setChoices(choices: NodeChoice[], selected: string) {
      nodeSelect.replaceChildren(new Option('オブジェクトを選択', ''));
      for (const choice of choices) nodeSelect.add(new Option(choice.name, choice.id));
      if (selected && !choices.some(choice => choice.id === selected)) {
        const unavailable = new Option(`参照先なし — ${selected}`, selected);
        unavailable.disabled = true;
        nodeSelect.add(unavailable);
      }
      nodeSelect.value = selected;
    }
    nodeSelect.ondragover = event => {
      if (event.dataTransfer?.types.includes('application/x-browser-engine-node')) event.preventDefault();
    };
    nodeSelect.ondrop = event => {
      const id = event.dataTransfer?.getData('application/x-browser-engine-node');
      if (!id || !nodeChoices.some(choice => choice.id === id)) return;
      event.preventDefault();
      nodeSelect.value = id;
    };
    const vector = document.createElement('div');
    vector.className = 'script-vector';
    const axes = ['X', 'Y', 'Z'].map(axis => {
      const input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.placeholder = axis;
      input.setAttribute('aria-label', 'Vector3 ' + axis);
      vector.append(input);
      return input;
    });
    function update(next: Variable) {
      const isVector = Array.isArray(next);
      vector.hidden = !isVector;
      const isNode = typeof next === 'object' && !isVector;
      nodeSelect.hidden = !isNode;
      nodeSelect.disabled = !isNode;
      nodeSelect.required = isNode;
      if (isNode) setChoices(nodeChoices, next.nodeId);
      value.hidden = isVector || isNode;
      value.disabled = isVector || isNode;
      axes.forEach((axis, index) => {
        axis.disabled = !isVector;
        axis.required = isVector;
        axis.value = isVector ? String(next[index]) : '';
      });
      value.type = kind.value === 'boolean' ? 'checkbox' : kind.value === 'number' ? 'number' : 'text';
      value.required = kind.value === 'number';
      if (value.type === 'checkbox') value.checked = next === true;
      else value.value = String(next);
    }
    update(initialValue);
    kind.onchange = () => {
      const defaults: Record<Kind, Variable> = { string: '', number: 0, boolean: false, vector3: [0, 0, 0], node: { nodeId: '' } };
      update(defaults[kind.value as Kind]);
    };
    const entry = { name, kind, value, axes, nodeSelect, setChoices };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '削除';
    remove.onclick = () => {
      entries.splice(entries.indexOf(entry), 1);
      row.remove();
      add.disabled = false;
    };
    name.oninput = () => { for (const item of entries) item.name.setCustomValidity(''); };
    row.append(name, kind, value, vector, nodeSelect, remove);
    rows.append(row);
    entries.push(entry);
    add.disabled = entries.length >= 32;
    return name;
  }

  for (const [name, value] of Object.entries(initial)) append(name, value);
  add.onclick = () => append('', '').focus();
  fieldset.append(legend, rows, add);
  return {
    element: fieldset,
    descriptions() {
      return entries.filter(entry => entry.name.value.trim())
        .map(entry => ({ name: entry.name.value, type: entry.kind.value }));
    },
    updateChoices(choices: NodeChoice[]) {
      nodeChoices = choices;
      for (const entry of entries) entry.setChoices(choices, entry.nodeSelect.value);
    },
    snapshot() {
      return JSON.stringify(entries.map(({ name, kind, value, axes, nodeSelect }) => [
        name.value, kind.value, value.type === 'checkbox' ? value.checked : value.value,
        ...axes.map(axis => axis.value), nodeSelect.value,
      ]));
    },
    read() {
      const result: ScriptProperties = Object.create(null);
      for (const entry of entries) {
        const name = entry.name.value;
        if (!name.trim() || Object.hasOwn(result, name)) {
          entry.name.setCustomValidity('変数名を入力し、重複しない名前にしてください。');
          entry.name.reportValidity();
          return undefined;
        }
        const { value, kind } = entry;
        result[name] = kind.value === 'vector3' ?
          [entry.axes[0].valueAsNumber, entry.axes[1].valueAsNumber, entry.axes[2].valueAsNumber] :
          kind.value === 'boolean' ? value.checked :
          kind.value === 'number' ? value.valueAsNumber :
          kind.value === 'node' ? { nodeId: entry.nodeSelect.value } : value.value;
      }
      return result;
    },
  };
}
