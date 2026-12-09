type Variable = string | number | boolean;
type Kind = 'string' | 'number' | 'boolean';

export function createVariableFields(initial: Record<string, Variable>) {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'script-variables';
  const legend = document.createElement('legend');
  legend.textContent = '公開変数';
  const rows = document.createElement('div');
  const entries: Array<{ name: HTMLInputElement; kind: HTMLSelectElement; value: HTMLInputElement }> = [];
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
    for (const [label, value] of [['文字列', 'string'], ['数値', 'number'], ['真偽値', 'boolean']]) {
      kind.add(new Option(label, value));
    }
    kind.value = typeof initialValue;
    const value = document.createElement('input');
    value.setAttribute('aria-label', '変数の値');
    value.placeholder = '値';
    value.step = 'any';
    value.maxLength = 1024;
    function update(next: Variable) {
      value.type = kind.value === 'boolean' ? 'checkbox' : kind.value === 'number' ? 'number' : 'text';
      value.required = kind.value === 'number';
      if (value.type === 'checkbox') value.checked = next === true;
      else value.value = String(next);
    }
    update(initialValue);
    kind.onchange = () => {
      const defaults: Record<Kind, Variable> = { string: '', number: 0, boolean: false };
      update(defaults[kind.value as Kind]);
    };
    const entry = { name, kind, value };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '削除';
    remove.onclick = () => {
      entries.splice(entries.indexOf(entry), 1);
      row.remove();
      add.disabled = false;
    };
    name.oninput = () => { for (const item of entries) item.name.setCustomValidity(''); };
    row.append(name, kind, value, remove);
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
    read() {
      const result: Record<string, Variable> = Object.create(null);
      for (const entry of entries) {
        const name = entry.name.value;
        if (!name.trim() || Object.hasOwn(result, name)) {
          entry.name.setCustomValidity('変数名を入力し、重複しない名前にしてください。');
          entry.name.reportValidity();
          return undefined;
        }
        const { value, kind } = entry;
        result[name] = kind.value === 'boolean' ? value.checked :
          kind.value === 'number' ? value.valueAsNumber : value.value;
      }
      return result;
    },
  };
}
