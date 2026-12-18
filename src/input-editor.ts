import { builtInTypes, defaultInput, inputActions, type InputAction } from './input-config';

type Binding = InputAction['bindings'][number];
const bindingNames: Record<Binding['device'], string> = {
  key: 'キー', pad: 'ゲームパッドのボタン', touch: 'タッチボタン',
  keys: '方向キー4つ', stick: 'ゲームパッドのスティック', touchStick: '画面スティック', drag: '視点ドラッグ',
};
function newBinding(device: Binding['device']): Binding {
  switch (device) {
    case 'key': return { device, code: 'Space' };
    case 'pad': return { device, index: 0 };
    case 'touch': return { device, control: 'jump' };
    case 'keys': return { device, left: 'KeyA', right: 'KeyD', down: 'KeyS', up: 'KeyW' };
    case 'stick': return { device, x: 0, y: 1, invertY: true };
    case 'touchStick': return { device };
    case 'drag': return { device, pointer: 'mouse' };
  }
}

export function openInputEditor(initial: InputAction[] | undefined, save: (actions: InputAction[]) => boolean) {
  let draft = structuredClone(initial ?? defaultInput);
  const dialog = document.createElement('dialog');
  dialog.className = 'input-dialog';
  dialog.setAttribute('aria-label', '入力設定');
  const title = document.createElement('h2');
  title.textContent = '入力設定';
  const list = document.createElement('div');
  const feedback = document.createElement('p');
  feedback.setAttribute('role', 'status');

  function button(label: string, action: () => void) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = label;
    control.onclick = action;
    return control;
  }
  function select<T extends string>(choices: readonly T[], value: T, update: (next: T) => void,
    title: (item: T) => string = item => item) {
    const control = document.createElement('select');
    for (const item of choices) control.add(new Option(title(item), item));
    control.value = value;
    control.onchange = () => update(control.value as T);
    return control;
  }

  function field(parent: HTMLElement, title: string, control: HTMLElement) {
    const label = document.createElement('label');
    label.append(title, control);
    parent.append(label);
  }

  function render() {
    list.replaceChildren();
    for (const action of draft) {
      const group = document.createElement('fieldset');
      const heading = document.createElement('legend');
      heading.textContent = action.name;
      group.append(heading);
      function value(title: string, current: string | number | boolean, update: (input: HTMLInputElement) => void,
        captureKey = false) {
        const input = document.createElement('input');
        input.type = typeof current === 'number' ? 'number' : typeof current === 'boolean' ? 'checkbox' : 'text';
        input.value = String(current);
        if (typeof current === 'boolean') input.checked = current;
        if (typeof current === 'number') input.step = 'any';
        input.oninput = () => update(input);
        if (captureKey) input.onkeydown = event => {
          if (event.code === 'Tab' || event.code === 'Escape') return;
          event.preventDefault();
          input.value = event.code;
          update(input);
        };
        return { title, input };
      }
      function attach(parent: HTMLElement, input: ReturnType<typeof value>) { field(parent, input.title, input.input); }
      const builtIn = Object.hasOwn(builtInTypes, action.name);
      if (!builtIn) {
        attach(group, value('名前', action.name, input => { action.name = input.value; heading.textContent = input.value; }));
        field(group, '種類', select(['button', 'axis2'] as const, action.type, next => {
          draft[draft.indexOf(action)] = { name: action.name, type: next, bindings: [] };
          render();
        }, type => type === 'button' ? 'ボタン' : '2軸'));
      }
      const bindingTypes = action.type === 'button' ? ['key', 'pad', 'touch'] as const
        : ['keys', 'stick', 'touchStick', 'drag'] as const;
      for (const [index, binding] of action.bindings.entries()) {
        const row = document.createElement('div');
        row.className = 'binding-row';
        field(row, '入力機器', select<Binding['device']>(bindingTypes, binding.device, device => {
          (action.bindings as Binding[])[index] = newBinding(device);
          render();
        }, device => bindingNames[device]));
        if (binding.device === 'key') attach(row, value('キー', binding.code, input => binding.code = input.value, true));
        if (binding.device === 'pad') attach(row, value('番号', binding.index, input => binding.index = input.valueAsNumber));
        if (binding.device === 'touch') field(row, 'ボタン', select(['jump', 'dash', 'attack'] as const,
          binding.control, control => binding.control = control));
        if (binding.device === 'keys') {
          for (const [axis, label] of [['left', '左'], ['right', '右'], ['up', '上'], ['down', '下']] as const) {
            attach(row, value(label, binding[axis], input => binding[axis] = input.value, true));
          }
        }
        if (binding.device === 'stick') {
          attach(row, value('X軸番号', binding.x, input => binding.x = input.valueAsNumber));
          attach(row, value('Y軸番号', binding.y, input => binding.y = input.valueAsNumber));
          attach(row, value('Y反転', binding.invertY ?? false, input => binding.invertY = input.checked));
        }
        if (binding.device === 'drag') {
          field(row, 'ポインター', select(['mouse', 'touch'] as const, binding.pointer,
            pointer => binding.pointer = pointer));
          attach(row, value('感度', binding.sensitivity ?? 0.007, input => binding.sensitivity = input.valueAsNumber));
        }
        row.append(button('割り当てを削除', () => { action.bindings.splice(index, 1); render(); }));
        group.append(row);
      }
      group.append(button('割り当てを追加', () => {
        if (action.bindings.length >= 16) return;
        (action.bindings as Binding[]).push(newBinding(bindingTypes[0]));
        render();
      }));
      if (!builtIn) group.append(button('アクションを削除', () => { draft = draft.filter(entry => entry !== action); render(); }));
      list.append(group);
    }
  }

  const tools = document.createElement('div');
  tools.className = 'tools';
  tools.append(button('アクションを追加', () => {
    if (draft.length >= 32) return;
    let index = 1;
    while (draft.some(action => action.name === 'Action' + index)) index++;
    draft.push({ name: 'Action' + index, type: 'button', bindings: [] });
    render();
  }), button('既定に戻す', () => { draft = structuredClone(defaultInput); render(); }),
  button('キャンセル', () => dialog.close()), button('適用', () => {
    const result = inputActions.safeParse(draft);
    if (!result.success) { feedback.textContent = result.error.issues[0].message; return; }
    if (save(result.data)) dialog.close();
    else feedback.textContent = '入力設定を適用できませんでした。';
  }));
  dialog.append(title, tools, feedback, list);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  render();
  dialog.showModal();
}
