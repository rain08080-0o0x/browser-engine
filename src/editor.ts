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
  const view = createEditorView(canvas, select);
  let loaded: ReturnType<typeof runtime.load>;
  const nodes = () => startScene(project).nodes;

  function select(id: string) {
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

  form.onsubmit = event => {
    event.preventDefault();
    const node = nodes().find(candidate => candidate.id === selected)!;
    const transform = structuredClone(node.transform);
    for (const [key] of fields) {
      transform[key] = ['X', 'Y', 'Z'].map(axis =>
        (form.elements.namedItem(key + axis) as HTMLInputElement).valueAsNumber,
      ) as Transform[typeof key];
    }
    node.transform = transform;
    applyTransform(loaded.nodes.get(node.id)!, transform);
  };
  play.onclick = () => load(project, !playing);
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
