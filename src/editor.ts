import { createHistory } from './history';
import { addNode, duplicateSubtree, subtree } from './scene-edit';
import { parseProject, startScene, type Project, type Transform } from './project';
import { applyTransform } from './scene';
import { createEditorView } from './editor-view';
import type { createRuntime } from './runtime';

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const fields = [
  ['position', '位置'], ['rotation', '回転 (°)'], ['scale', '拡縮'],
] as const;

export function startEditor(canvas: HTMLCanvasElement, runtime: ReturnType<typeof createRuntime>, initial: Project) {
  let project = initial;
  let selected = startScene(project).nodes.find(node => node.components.some(c => c.type === 'keyboardMovement'))?.id
    ?? startScene(project).activeCameraId;
  let playing = false;
  const form = element<HTMLFormElement>('transform');
  const play = element<HTMLButtonElement>('play');
  const open = element<HTMLInputElement>('open');
  const status = element('status');
  const history = createHistory<{ project: Project; selected: string }>();
  const snapshot = () => ({ project, selected });
  const view = createEditorView(canvas, select, (id, transform) => {
    commitTransform(id, transform);
  });
  const undo = element<HTMLButtonElement>('undo');
  const redo = element<HTMLButtonElement>('redo');
  const parent = element<HTMLSelectElement>('parent');
  const deleteButton = element<HTMLButtonElement>('delete');
  const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const refreshHistory = () => {
    undo.disabled = playing || !history.canUndo;
    redo.disabled = playing || !history.canRedo;
  };
  let loaded: ReturnType<typeof runtime.load>;
  const nodes = () => startScene(project).nodes;

  function select(id: string) {
    if (view.dragging) return;
    selected = id;
    renderPanels();
  }

  function renderPanels() {
    const hierarchy = element('nodes');
    const byParent = new Map<string | null, ReturnType<typeof nodes>>();
    for (const node of nodes()) {
      const siblings = byParent.get(node.parentId) ?? [];
      siblings.push(node);
      byParent.set(node.parentId, siblings);
    }
    function branch(parent: string | null): HTMLUListElement {
      const list = document.createElement('ul');
      for (const node of byParent.get(parent) ?? []) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.textContent = node.name;
        button.setAttribute('aria-pressed', String(node.id === selected));
        button.onclick = () => select(node.id);
        item.append(button);
        if (byParent.has(node.id)) item.append(branch(node.id));
        list.append(item);
      }
      return list;
    }
    hierarchy.replaceChildren(branch(null));
    const node = nodes().find(candidate => candidate.id === selected)!;
    const descendants = new Set(subtree(startScene(project), node.id).map(item => item.id));
    parent.replaceChildren(new Option('ルート', ''));
    for (const candidate of nodes()) {
      if (!descendants.has(candidate.id)) parent.add(new Option(candidate.name, candidate.id));
    }
    parent.value = node.parentId ?? '';
    deleteButton.disabled = descendants.has(startScene(project).activeCameraId);
    deleteButton.title = deleteButton.disabled ? '有効なカメラは削除できません。' : '';
    form.replaceChildren();
    for (const [key, title] of fields) {
      const group = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = title;
      group.append(legend);
      for (const [index, axis] of ['X', 'Y', 'Z'].entries()) {
        const label = document.createElement('label');
        label.textContent = axis;
        const input = document.createElement('input');
        input.name = key + axis;
        input.type = 'number';
        input.step = 'any';
        input.required = true;
        if (key === 'scale') input.min = '0.001';
        input.value = String(node.transform[key][index]);
        label.append(input);
        group.append(label);
      }
      form.append(group);
    }
    const apply = document.createElement('button');
    apply.textContent = '変形を適用';
    form.append(apply);
    element('components').textContent = node.components.map(component => component.type).join(' · ');
    view.highlight(node.id);
  }

  function load(next: Project, nextPlaying: boolean) {
    view.detach();
    loaded = runtime.load(next, nextPlaying);
    project = next;
    playing = nextPlaying;
    refreshHistory();
    if (!nodes().some(node => node.id === selected)) selected = startScene(project).activeCameraId;
    play.textContent = playing ? '停止' : '再生';
    open.disabled = playing;
    element('hierarchy').hidden = playing;
    element('inspector').hidden = playing;
    status.textContent = playing ? 'WASD または矢印キーで移動' : project.name;
    if (playing) canvas.focus();
    else {
      view.attach(loaded);
      renderPanels();
    }
  }

  function edit(change: (next: Project) => string, rebuild = true) {
    const previous = snapshot();
    const draft = structuredClone(project);
    let nextSelection: string;
    let validated: Project;
    try {
      nextSelection = change(draft);
      validated = parseProject(draft);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
      applyTransform(loaded.nodes.get(selected)!, nodes().find(node => node.id === selected)!.transform);
      renderPanels();
      return;
    }
    if (JSON.stringify(project) === JSON.stringify(validated)) return;
    selected = nextSelection;
    if (rebuild) load(validated, false);
    else {
      project = validated;
      applyTransform(loaded.nodes.get(selected)!, nodes().find(node => node.id === selected)!.transform);
      renderPanels();
    }
    status.textContent = project.name;
    history.record(previous);
    refreshHistory();
  }

  function commitTransform(id: string, transform: Transform) {
    edit(next => {
      startScene(next).nodes.find(node => node.id === id)!.transform = transform;
      return id;
    }, false);
  }

  function restore(entry: ReturnType<typeof snapshot> | undefined) {
    if (!entry) return;
    selected = entry.selected;
    load(entry.project, false);
  }

  undo.onclick = () => { if (!view.dragging) restore(history.undo(snapshot())); };
  redo.onclick = () => { if (!view.dragging) restore(history.redo(snapshot())); };
  parent.onchange = () => {
    if (view.dragging) return;
    edit(next => {
      startScene(next).nodes.find(node => node.id === selected)!.parentId = parent.value || null;
      return selected;
    });
  };
  element('add').onclick = () => {
    if (!view.dragging) edit(next => addNode(startScene(next),
      element<HTMLSelectElement>('add-kind').value as Parameters<typeof addNode>[1]));
  };
  element('duplicate').onclick = () => {
    if (!view.dragging) edit(next => duplicateSubtree(startScene(next), selected));
  };
  deleteButton.onclick = () => {
    if (view.dragging) return;
    edit(next => {
      const scene = startScene(next);
      const removed = new Set(subtree(scene, selected).map(node => node.id));
      const parentId = scene.nodes.find(node => node.id === selected)!.parentId;
      scene.nodes = scene.nodes.filter(node => !removed.has(node.id));
      return parentId ?? scene.activeCameraId;
    });
  };
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === 'position'));
    button.onclick = () => {
      if (view.dragging) return;
      for (const candidate of modeButtons) candidate.setAttribute('aria-pressed', String(candidate === button));
      view.setMode(button.dataset.mode as Parameters<typeof view.setMode>[0]);
    };
  }
  function shortcuts(event: KeyboardEvent) {
    const target = event.target;
    if (!playing && view.dragging && event.code === 'Escape') {
      event.preventDefault();
      load(project, false);
      return;
    }
    if (playing || view.dragging || (target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)))) return;
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
      event.preventDefault();
      (event.shiftKey ? redo : undo).click();
    } else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyY') {
      event.preventDefault();
      redo.click();
    } else if (!event.altKey && !event.ctrlKey && !event.metaKey) {
      const index = ['KeyW', 'KeyE', 'KeyR'].indexOf(event.code);
      if (index !== -1) modeButtons[index].click();
    }
  }
  window.addEventListener('keydown', shortcuts);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) {
      window.removeEventListener('keydown', shortcuts);
      view.detach();
    }
  });

  form.onsubmit = event => {
    event.preventDefault();
    if (view.dragging) return;
    const node = nodes().find(candidate => candidate.id === selected)!;
    const transform = structuredClone(node.transform);
    for (const [key] of fields) {
      transform[key] = ['X', 'Y', 'Z'].map(axis =>
        (form.elements.namedItem(key + axis) as HTMLInputElement).valueAsNumber,
      ) as Transform[typeof key];
    }
    commitTransform(node.id, transform);
  };
  play.onclick = () => { if (!view.dragging) load(project, !playing); };
  element('save').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.download = 'game.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  open.onchange = async () => {
    const file = open.files?.[0];
    open.value = '';
    if (!file) return;
    open.disabled = true;
    play.disabled = true;
    try {
      if (file.size > 1024 * 1024) throw new Error('試作の上限は1 MiBです。');
      load(parseProject(JSON.parse(await file.text())), false);
      history.clear();
      refreshHistory();
    } catch (error) {
      status.textContent = `読み込み失敗 — ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      open.disabled = false;
      play.disabled = false;
    }
  };
  load(initial, false);
  element('actions').hidden = false;
}
