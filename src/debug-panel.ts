import type { ColliderPreviewMode } from './collider-preview';
import type { createRuntime } from './runtime';

type Debug = ReturnType<typeof createRuntime>['debug'];

export function createDebugPanel(debug: Debug, selectEditorNode: (id: string) => void) {
  const panel = document.querySelector<HTMLElement>('#runtime-debug')!;
  const pause = document.querySelector<HTMLButtonElement>('#debug-pause')!;
  const step = document.querySelector<HTMLButtonElement>('#debug-step')!;
  const objects = document.querySelector<HTMLSelectElement>('#debug-object')!;
  const collision = document.querySelector<HTMLSelectElement>('#debug-colliders')!;
  const legend = document.querySelector<HTMLElement>('#debug-collider-legend')!;
  const state = document.querySelector<HTMLElement>('#debug-state')!;
  const frame = document.querySelector<HTMLElement>('#debug-frame')!;
  const transform = document.querySelector<HTMLElement>('#debug-transform')!;
  const consolePanel = document.querySelector<HTMLElement>('#diagnostics')!;
  const filters = document.querySelector<HTMLElement>('#console-filters')!;
  const consoleButton = document.querySelector<HTMLButtonElement>('#console-toggle')!;
  const list = document.querySelector<HTMLOListElement>('#script-log')!;
  const level = document.querySelector<HTMLSelectElement>('#console-level')!;
  const query = document.querySelector<HTMLInputElement>('#console-search')!;
  const clear = document.querySelector<HTMLButtonElement>('#console-clear')!;
  const levelNames = { log: 'ログ', warning: '警告', error: 'エラー' } as const;
  const stateNames = { running: '再生中', pausing: '一時停止中（処理待ち）', paused: '一時停止中', stepping: '更新中' } as const;
  let request = 0;
  let revision = -1;

  function write(element: HTMLElement, value: string) {
    if (element.textContent !== value) element.textContent = value;
  }

  function update() {
    const snapshot = debug.snapshot();
    panel.hidden = !snapshot.running;
    if (snapshot.revision !== revision) {
      revision = snapshot.revision;
      objects.replaceChildren(new Option('オブジェクトを選択', ''), ...Array.from(snapshot.names,
        ([id, name]) => new Option(name === id ? name : `${name} (${id})`, id)));
      for (const row of list.querySelectorAll<HTMLLIElement>('li')) refreshTarget(row, snapshot);
    }
    if (objects.value !== snapshot.selected) objects.value = snapshot.selected;
    if (!snapshot.running) return;
    const busy = snapshot.state === 'pausing' || snapshot.state === 'stepping';
    pause.disabled = busy;
    step.disabled = snapshot.state !== 'paused';
    write(pause, snapshot.state === 'paused' ? '再開' : '一時停止');
    write(state, stateNames[snapshot.state]);
    write(frame, `更新 ${snapshot.frame}`);
    write(transform, snapshot.position
      ? `位置 (${snapshot.position.map(value => value.toFixed(2)).join(', ')}) · 接地 ${snapshot.grounded ? 'はい' : 'いいえ'}`
      : '位置・接地 —');
    request = requestAnimationFrame(update);
  }

  function refreshTarget(row: HTMLLIElement, snapshot = debug.snapshot()) {
    const button = row.querySelector<HTMLButtonElement>('button');
    if (button) button.disabled = !row.dataset.node ||
      row.dataset.scene !== String(snapshot.scene) || !snapshot.names.has(row.dataset.node);
  }

  function filter(row: HTMLLIElement) {
    const search = query.value.trim().toLocaleLowerCase();
    row.hidden = (level.value !== 'all' && row.dataset.level !== level.value) ||
      !row.textContent?.toLocaleLowerCase().includes(search);
  }

  function decorate(row: HTMLLIElement) {
    const label = document.createElement('small');
    const kind = row.dataset.level as keyof typeof levelNames;
    label.textContent = [row.dataset.time, levelNames[kind], row.dataset.category,
      row.dataset.sceneName, row.dataset.nodeName].filter(Boolean).join(' · ');
    label.className = 'console-entry-meta';
    row.prepend(label);
    if (row.dataset.node) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '選択';
      button.onclick = () => {
        const id = row.dataset.node!;
        const snapshot = debug.snapshot();
        if (row.dataset.scene !== String(snapshot.scene) || !snapshot.names.has(id)) return;
        if (snapshot.running) debug.select(id);
        else selectEditorNode(id);
      };
      row.append(button);
      refreshTarget(row);
    }
    filter(row);
  }

  function refresh() { cancelAnimationFrame(request); update(); }

  pause.onclick = () => { debug.togglePause(); refresh(); };
  step.onpointerdown = event => event.preventDefault();
  step.onclick = () => { debug.stepFrame(); refresh(); };
  objects.onchange = () => debug.select(objects.value);
  collision.onchange = () => {
    debug.setPreview(collision.value as ColliderPreviewMode);
    legend.hidden = collision.value === 'off';
  };
  consoleButton.onclick = () => {
    consolePanel.hidden = !consolePanel.hidden;
    consoleButton.setAttribute('aria-expanded', String(!consolePanel.hidden));
    if (!consolePanel.hidden) consolePanel.scrollIntoView({ block: 'nearest' });
  };
  clear.onclick = () => list.replaceChildren();
  level.onchange = query.oninput = () => { for (const row of list.querySelectorAll('li')) filter(row); };
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof HTMLLIElement)) continue;
      decorate(node);
      if (node.dataset.level === 'error') consolePanel.hidden = false;
    }
    consoleButton.setAttribute('aria-expanded', String(!consolePanel.hidden));
  });
  observer.observe(list, { childList: true });
  filters.hidden = false;
  return {
    refresh,
    dispose() { cancelAnimationFrame(request); observer.disconnect(); },
  };
}
