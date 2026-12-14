import type { Asset, GameAction } from './project';

export function createActionFields(initial: GameAction[] | undefined, assets: Asset[], scenes: { id: string; name: string }[]) {
  const element = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = 'アクション';
  const rows = document.createElement('div');
  const types = [['scene', 'シーン切替'], ['score', '得点'], ['sound', '音声再生']] as const;
  const entries: { read: () => GameAction }[] = [];
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = 'アクションを追加';
  function append(value: GameAction) {
    const row = document.createElement('div');
    const kind = document.createElement('select');
    kind.setAttribute('aria-label', 'アクションの種類');
    for (const [id, name] of types) kind.add(new Option(name, id));
    kind.value = value.type;
    const target = document.createElement('select');
    const number = document.createElement('input');
    number.type = 'number';
    number.step = '1';
    function update(action: GameAction) {
      const sound = action.type === 'sound';
      const score = action.type === 'score';
      const options = sound ? assets.filter(asset => asset.kind === 'audio') : scenes;
      target.replaceChildren(new Option('対象を選択', ''));
      for (const option of options) target.add(new Option(option.name, option.id));
      target.value = score ? '' : sound ? action.assetId : action.sceneId;
      target.setAttribute('aria-label', sound ? '再生する音声' : '切り替えるシーン');
      target.hidden = score;
      target.disabled = score;
      number.hidden = sound;
      number.disabled = sound;
      number.min = score ? '1' : '0';
      number.value = score ? String(action.amount) : sound ? '' : String(action.minimumScore ?? '');
      number.setAttribute('aria-label', score ? '加算する得点' : '必要得点');
    }
    update(value);
    kind.onchange = () => update(kind.value === 'score' ? { type: 'score', amount: 1 }
      : kind.value === 'scene' ? { type: 'scene', sceneId: '' } : { type: 'sound', assetId: '' });
    const entry = {
      read(): GameAction {
        if (kind.value === 'sound') return { type: 'sound', assetId: target.value };
        if (kind.value === 'score') return { type: 'score', amount: number.valueAsNumber };
        return { type: 'scene', sceneId: target.value,
          ...(number.value || number.validity.badInput ? { minimumScore: number.valueAsNumber } : {}) };
      },
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'アクションを削除';
    remove.onclick = () => {
      entries.splice(entries.indexOf(entry), 1);
      row.remove();
      add.disabled = false;
    };
    entries.push(entry);
    add.disabled = entries.length >= 20;
    row.append(kind, target, number, remove);
    rows.append(row);
  }
  for (const action of initial ?? []) append(action);
  add.onclick = () => append({ type: 'score', amount: 1 });
  element.append(legend, rows, add);
  return {
    element,
    read: () => entries.length || initial ? entries.map(entry => entry.read()) : undefined,
  };
}
