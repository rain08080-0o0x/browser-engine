import { openInputEditor } from './input-editor';
import { createDebugPanel } from './debug-panel';
import { detachPrefab, discardedOverrides, findPrefab, placePrefab, registerPrefab, resetPrefabOverrides, updatePrefab } from './prefab';
import { openPrefabEditor } from './prefab-editor';
import { editorSettings } from './editor-settings';
import { needsCpp } from './prepare-cpp-project';
import { needsCSharp } from './prepare-csharp-project';
import { touchGameplay } from './touch-controls';
import { enableTransformInput } from './transform-input';
import { enableHierarchyDrag } from './hierarchy-drag';
import { createGameUi } from './game-ui';
import { renderComponents } from './inspector';
import { archiveProject, parseArchive, readAsset } from './archive';
import { saveWorkspace } from './storage';
import type { AssetFiles } from './project';
import { createHistory } from './history';
import { addNode, canMoveHierarchyNode, duplicateSubtree, moveHierarchyNode, subtree } from './scene-edit';
import { parseProject, runtimeProject, startScene, validateEditorProject, type Project, type Transform } from './project';
import { applyTransform } from './scene';
import { createEditorView } from './editor-view';
import type { ColliderPreviewMode } from './collider-preview';
import type { createRuntime } from './runtime';

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const searchText = (value: string) => value.trim().normalize('NFKC').toLowerCase();
const fields = [
  ['position', '位置'], ['rotation', '回転 (°)'], ['scale', '拡縮'],
] as const;

export function startEditor(canvas: HTMLCanvasElement, runtime: ReturnType<typeof createRuntime>, initial: Project, initialFiles: AssetFiles) {
  let project = initial;
  let files = initialFiles;
  let saveTimer: ReturnType<typeof setTimeout>;
  let saveQueue = Promise.resolve();
  let saveRevision = 0;
  let busy = false;
  const assetOpen = element<HTMLInputElement>('asset-open');
  const hierarchySearch = element<HTMLInputElement>('hierarchy-search');
  const assetSearch = element<HTMLInputElement>('asset-search');
  const saveStatus = element('save-status');
  const selectedFiles = () => Object.fromEntries(project.assets.map(asset => [asset.sha256, files[asset.sha256]]));
  function scheduleSave() {
    clearTimeout(saveTimer);
    const revision = ++saveRevision;
    saveStatus.textContent = '保存待ち';
    const entry = { project, files: selectedFiles() };
    saveTimer = setTimeout(() => {
      saveQueue = saveQueue.then(async () => {
        try {
          await saveWorkspace(entry);
          if (revision === saveRevision) saveStatus.textContent = '自動保存済み';
        } catch {
          if (revision === saveRevision) saveStatus.textContent = '自動保存できません。ZIPで保存できます。';
        }
      });
    }, 350);
  }
  let selected = startScene(project).nodes.find(node => node.components.some(c => c.type === 'keyboardMovement'))?.id
    ?? startScene(project).activeCameraId;
  let playing = false;
  let editingSceneId = startScene(project).id;
  const editingScene = (target: Project = project) =>
    target.scenes.find(scene => scene.id === editingSceneId) ?? startScene(target);
  const sceneSelect = element<HTMLSelectElement>('scene-select');
  const form = element<HTMLFormElement>('transform');
  const debuggerPanel = createDebugPanel(runtime.debug, id => { select(id); setMobilePanel('inspector'); });
  const play = element<HTMLButtonElement>('play');
  const open = element<HTMLInputElement>('open');
  const status = element('status');
  const history = createHistory<{ project: Project; selected: string; sceneId: string }>();
  const snapshot = () => ({ project, selected, sceneId: editingSceneId });
  const view = createEditorView(canvas, select, (id, transform) => {
    commitTransform(id, transform);
  });
  const undo = element<HTMLButtonElement>('undo');
  const redo = element<HTMLButtonElement>('redo');
  const parent = element<HTMLSelectElement>('parent');
  const objectName = element<HTMLInputElement>('object-name');
  const deleteButton = element<HTMLButtonElement>('delete');
  const collapsed = new Map<string, Set<string>>();
  let lastTreeSelection: string | undefined;
  const showFrustum = element<HTMLInputElement>('show-frustum');
  showFrustum.onchange = () => view.setFrustumVisible(showFrustum.checked);
  const colliderPreview = element<HTMLSelectElement>('collider-preview');
  const colliderLegend = element('collider-legend');
  function updateColliderPreview() {
    const mode = colliderPreview.value as ColliderPreviewMode;
    view.setColliderPreviewMode(mode);
    colliderLegend.hidden = mode === 'off';
  }
  colliderPreview.onchange = updateColliderPreview;
  updateColliderPreview();
  const showEditorUi = element<HTMLInputElement>('show-editor-ui');
  let editorUi: ReturnType<typeof createGameUi> | undefined;
  function renderEditorUi() {
    editorUi?.dispose();
    editorUi = undefined;
    if (playing || !showEditorUi.checked) return;
    const scene = editingScene();
    if (!scene.nodes.some(node => node.components.some(component => component.type === 'ui'))) return;
    editorUi = createGameUi(element('editor-ui'), scene, project.assets, files);
    editorUi.mount(0);
  }
  showEditorUi.onchange = renderEditorUi;
  element('focus-selection').onclick = () => view.focusSelection();
  element('mobile-focus').onclick = () => view.focusSelection();
  const editorMain = element('editor-main');
  const panelButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mobile-panel]'));
  function setMobilePanel(panel?: string) {
    if (panel) editorMain.dataset.panel = panel;
    else delete editorMain.dataset.panel;
    for (const button of panelButtons) {
      button.setAttribute('aria-expanded', String(panel === button.dataset.mobilePanel));
    }
  }
  for (const button of panelButtons) {
    button.onclick = () => {
      const panel = button.dataset.mobilePanel;
      setMobilePanel(editorMain.dataset.panel === panel ? undefined : panel);
    };
  }
  const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const refreshHistory = () => {
    undo.disabled = playing || !history.canUndo;
    redo.disabled = playing || !history.canRedo;
  };
  let loaded: ReturnType<typeof runtime.load>;
  const nodes = () => editingScene().nodes;

  const resetHierarchyDrag = enableHierarchyDrag(element('nodes'), element('hierarchy-root-drop'),
    () => !playing && !busy && !view.dragging,
    (id, drop) => {
      if (playing || busy || view.dragging || !canMoveHierarchyNode(editingScene(), id, drop)) return false;
      if (findPrefab(project, editingSceneId, id)?.isRoot === false) return false;
      const target = drop.kind === 'root' ? undefined : findPrefab(project, editingSceneId, drop.targetId);
      return !target || (target.isRoot && drop.kind !== 'inside');
    },
    (id, drop) => edit(next => {
      moveHierarchyNode(editingScene(next), id, drop);
      return id;
    }),
  );

  function select(id: string) {
    if (view.dragging || busy) return;
    selected = id;
    renderPanels();
  }

  type ComponentDraft = { sceneId: string; nodeId: string; inspector: ReturnType<typeof renderComponents> };
  const componentDrafts = new Map<string, ComponentDraft>();

  function pruneDrafts() {
    for (const [key, draft] of componentDrafts) {
      if (!draft.inspector.hasPending() || !project.scenes.some(scene =>
        scene.id === draft.sceneId && scene.nodes.some(node => node.id === draft.nodeId))) {
        componentDrafts.delete(key);
      }
    }
  }

  function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }

  function applyPending(feedback: HTMLElement) {
    if (playing || !editorSettings.autoApplyBeforeRun) return true;
    pruneDrafts();
    if (!componentDrafts.size) return true;
    const previous = snapshot();
    const next = structuredClone(project);
    let affected: ComponentDraft | undefined;
    let validated: Project;
    try {
      for (const draft of componentDrafts.values()) {
        affected = draft;
        const node = next.scenes.find(scene => scene.id === draft.sceneId)!.nodes.find(node => node.id === draft.nodeId)!;
        node.components = draft.inspector.read(node.components);
      }
      validated = validateEditorProject(next);
    } catch (error) {
      const issue = error instanceof Error && 'issues' in error
        ? (error.issues as { path: PropertyKey[]; message: string }[])[0] : undefined;
      if (issue?.path[0] === 'scenes' && typeof issue.path[1] === 'number' &&
          issue.path[2] === 'nodes' && typeof issue.path[3] === 'number') {
        const scene = next.scenes[issue.path[1]];
        const key = JSON.stringify([scene?.id, scene?.nodes[issue.path[3]]?.id]);
        affected = componentDrafts.get(key) ?? affected;
      }
      if (affected) {
        const sceneChanged = editingSceneId !== affected.sceneId;
        editingSceneId = affected.sceneId;
        selected = affected.nodeId;
        if (sceneChanged) load(project, false);
        else renderPanels();
        setMobilePanel('inspector');
      }
      feedback.textContent = `自動適用できません — ${issue?.message ?? errorMessage(error)}`;
      return false;
    }

    componentDrafts.clear();
    load(validated, false);
    if (JSON.stringify(previous.project) !== JSON.stringify(validated)) {
      history.record(previous);
      refreshHistory();
      scheduleSave();
    }
    return true;
  }

  function renderHierarchy() {
    const hierarchy = element('nodes');
    const focused = document.activeElement;
    const focusedId = focused instanceof HTMLElement && hierarchy.contains(focused) ? focused.dataset.nodeId : undefined;
    const scope = JSON.stringify([project.id, editingSceneId]);
    const folded = collapsed.get(scope) ?? new Set<string>();
    collapsed.set(scope, folded);
    let ancestor = nodes().find(node => node.id === selected)?.parentId;
    while (ancestor) {
      folded.delete(ancestor);
      ancestor = nodes().find(node => node.id === ancestor)?.parentId;
    }
    const scroll = { top: hierarchy.scrollTop, left: hierarchy.scrollLeft };
    const byParent = new Map<string | null, ReturnType<typeof nodes>>();
    const entries = nodes();
    const query = searchText(hierarchySearch.value);
    const byId = new Map(entries.map(node => [node.id, node]));
    const visible = new Set<string>();
    if (query) {
      for (const node of entries) {
        if (![node.name, node.id].some(value => searchText(value).includes(query))) continue;
        let match = byId.get(node.id);
        while (match && !visible.has(match.id)) {
          visible.add(match.id);
          match = match.parentId === null ? undefined : byId.get(match.parentId);
        }
      }
    }
    for (const node of entries) {
      if (query && !visible.has(node.id)) continue;
      const siblings = byParent.get(node.parentId) ?? [];
      siblings.push(node);
      byParent.set(node.parentId, siblings);
    }
    function branch(parent: string | null): HTMLUListElement {
      const list = document.createElement('ul');
      for (const node of byParent.get(parent) ?? []) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        const row = document.createElement('div');
        row.className = 'hierarchy-row';
        row.dataset.nodeId = node.id;
        button.draggable = true;
        button.className = 'hierarchy-node';
        button.dataset.nodeId = node.id;
        button.textContent = node.name;
        if (findPrefab(project, editingSceneId, node.id)) button.dataset.prefab = '';
        button.setAttribute('aria-pressed', String(node.id === selected));
        button.onclick = () => {
          select(node.id);
          if (editorMain.dataset.panel === 'hierarchy') setMobilePanel();
        };
        if (byParent.has(node.id) && query) {
          row.append(button);
          item.append(row, branch(node.id));
        } else if (byParent.has(node.id)) {
          const children = branch(node.id);
          const disclosure = document.createElement('button');
          disclosure.className = 'hierarchy-disclosure';
          function updateDisclosure() {
            const open = !folded.has(node.id);
            disclosure.textContent = open ? '▾' : '▸';
            disclosure.setAttribute('aria-expanded', String(open));
            disclosure.setAttribute('aria-label', `${node.name}の子を${open ? '閉じる' : '開く'}`);
            children.hidden = !open;
          }
          disclosure.onclick = () => {
            if (folded.has(node.id)) folded.delete(node.id);
            else folded.add(node.id);
            updateDisclosure();
          };
          updateDisclosure();
          row.append(disclosure, button);
          item.append(row, children);
        } else {
          row.append(button);
          item.append(row);
        }
        list.append(item);
      }
      return list;
    }
    resetHierarchyDrag();
    if (query && !visible.size) {
      const empty = document.createElement('p');
      empty.textContent = '該当するオブジェクトがありません。';
      hierarchy.replaceChildren(empty);
    } else hierarchy.replaceChildren(branch(null));
    hierarchy.scrollTo(scroll);
    const selectionKey = JSON.stringify([scope, selected]);
    if (selectionKey !== lastTreeSelection) {
      lastTreeSelection = selectionKey;
      const row = hierarchy.querySelector<HTMLElement>(`.hierarchy-node[data-node-id="${CSS.escape(selected)}"]`);
      if (row) {
        const bounds = hierarchy.getBoundingClientRect();
        const item = row.getBoundingClientRect();
        if (item.top < bounds.top) hierarchy.scrollTop += item.top - bounds.top;
        if (item.bottom > bounds.top + hierarchy.clientHeight) {
          hierarchy.scrollTop += item.bottom - bounds.top - hierarchy.clientHeight;
        }
      }
    }
    if (focusedId) hierarchy.querySelector<HTMLElement>(`.hierarchy-node[data-node-id="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
  }

  function renderPanels() {
    renderHierarchy();
    const node = nodes().find(candidate => candidate.id === selected)!;
    const descendants = new Set(subtree(editingScene(), node.id).map(item => item.id));
    const linked = findPrefab(project, editingSceneId, node.id);
    parent.disabled = linked?.isRoot === false;
    parent.replaceChildren(new Option('ルート', ''));
    objectName.value = node.name;
    for (const candidate of nodes()) {
      if (!descendants.has(candidate.id) && !findPrefab(project, editingSceneId, candidate.id)) parent.add(new Option(candidate.name, candidate.id));
    }
    parent.value = node.parentId ?? '';
    element('scene-id').textContent = editingSceneId;
    element<HTMLInputElement>('selected-object-id').value = node.id;
    deleteButton.disabled = descendants.has(editingScene().activeCameraId) || linked?.isRoot === false;
    element<HTMLButtonElement>('duplicate').disabled = linked?.isRoot === false;
    renderPrefabSelection(linked);
    deleteButton.title = deleteButton.disabled ? '有効なカメラは削除できません。' : '';
    const transform = document.createElement('fieldset');
    transform.className = 'transform-fields';
    const legend = document.createElement('legend');
    legend.textContent = 'Transform';
    transform.append(legend);
    for (const [key, title] of fields) {
      const row = document.createElement('div');
      row.className = 'transform-row';
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', title);
      const name = document.createElement('span');
      name.className = 'transform-row-name';
      name.textContent = title;
      row.append(name);
      for (const [index, axis] of ['X', 'Y', 'Z'].entries()) {
        const label = document.createElement('label');
        label.textContent = axis;
        const input = document.createElement('input');
        input.name = key + axis;
        input.type = 'number';
        input.step = 'any';
        input.required = true;
        input.setAttribute('aria-label', `${title} ${axis}`);
        input.title = '横にドラッグ、またはダブルクリックで入力';
        if (key === 'scale') input.min = '0.001';
        input.value = String(node.transform[key][index]);
        enableTransformInput(input, key === 'rotation' ? 1 : key === 'scale' ? 0.01 : 0.05,
          () => form.requestSubmit());
        label.append(input);
        row.append(label);
      }
      transform.append(row);
    }
    const hint = document.createElement('small');
    hint.className = 'transform-hint';
    hint.textContent = '横ドラッグで調整。ダブルクリックまたはEnterで数値入力。';
    transform.append(hint);
    form.replaceChildren(transform);
    const componentPanel = element('components');
    pruneDrafts();
    const sceneId = editingSceneId;
    const key = JSON.stringify([sceneId, node.id]);
    let draft = componentDrafts.get(key);
    if (!draft) {
      const inspector = renderComponents(componentPanel, node, project.assets, editingScene().activeCameraId,
        (mode, activate) => {
          if (busy || view.dragging) return;
          const previous = snapshot();
          const next = structuredClone(project);
          const scene = editingScene(next);
          const target = scene.nodes.find(item => item.id === node.id)!;
          let validated: Project;
          try {
            target.components = inspector.read(target.components, mode);
            if (activate) scene.activeCameraId = node.id;
            validated = validateEditorProject(next);
          } catch (error) {
            status.textContent = errorMessage(error);
            return;
          }
          inspector.accept(mode, target.components);
          if (JSON.stringify(project) === JSON.stringify(validated)) return;
          load(validated, false);
          history.record(previous);
          refreshHistory();
          scheduleSave();
        }, { locked: Boolean(linked), nodes: nodes(), scenes: project.scenes, input: () => project.input });
      draft = { sceneId, nodeId: node.id, inspector };
      componentDrafts.set(key, draft);
    }
    draft.inspector.show(project.assets, nodes());
    view.highlight(node.id);
    renderAssets();
  }

  function load(next: Project, nextPlaying: boolean, prepared?: { project: Project; files: AssetFiles }) {
    if (!next.saveId) next = { ...next, saveId: crypto.randomUUID() };
    resetHierarchyDrag();
    view.detach();
    loaded = runtime.load(prepared?.project ?? next, nextPlaying, prepared?.files ?? files,
      nextPlaying ? next.startSceneId : editingScene(next).id);
    const scene = loaded;
    void scene.ready.then(() => {
      if (loaded === scene && !playing) view.highlight(selected);
    }).catch(error => {
      if (loaded === scene) {
        status.textContent = `モデルの読み込みに失敗しました — ${String(error)}`;
        runtime.debug.report(errorMessage(error), 'error', undefined, '素材');
      }
    });
    project = next;
    editingSceneId = editingScene().id;
    sceneSelect.replaceChildren(...project.scenes.map(scene =>
      new Option(scene.name + (scene.id === project.startSceneId ? '（開始）' : ''), scene.id)));
    sceneSelect.value = editingSceneId;
    element<HTMLButtonElement>('scene-start').disabled = editingSceneId === project.startSceneId;
    playing = nextPlaying;
    editorMain.toggleAttribute('data-editor', !playing);
    if (playing) setMobilePanel();
    refreshHistory();
    if (!nodes().some(node => node.id === selected)) selected = editingScene().activeCameraId;
    play.textContent = playing ? '停止' : '再生';
    open.disabled = playing;
    element('hierarchy').hidden = playing;
    element('inspector').hidden = playing;
    element('assets-panel').hidden = playing;
    element<HTMLButtonElement>('sample').disabled = playing;
    element<HTMLButtonElement>('character-course').disabled = playing;
    element<HTMLButtonElement>('combat-course').disabled = playing;
    element<HTMLButtonElement>('input-settings').disabled = playing;
    status.textContent = playing ? (touchGameplay ? '画面のスティックで移動' : 'WASD または矢印キーで移動') : project.name;
    renderEditorUi();
    debuggerPanel.refresh();
    if (playing) canvas.focus({ preventScroll: true });
    else {
      view.attach(loaded, nodes());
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
      validated = validateEditorProject(draft);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
      applyTransform(loaded.nodes.get(selected)!, nodes().find(node => node.id === selected)!.transform);
      renderPanels();
      return false;
    }
    if (JSON.stringify(project) === JSON.stringify(validated)) return true;
    selected = nextSelection;
    if (rebuild) load(validated, false);
    else {
      project = validated;
      renderEditorUi();
      applyTransform(loaded.nodes.get(selected)!, nodes().find(node => node.id === selected)!.transform);
      renderPanels();
    }
    status.textContent = project.name;
    history.record(previous);
    refreshHistory();
    scheduleSave();
    return true;
  }

  function commitTransform(id: string, transform: Transform) {
    edit(next => {
      editingScene(next).nodes.find(node => node.id === id)!.transform = transform;
      return id;
    }, false);
  }

  function restore(entry: ReturnType<typeof snapshot> | undefined) {
    if (!entry) return;
    componentDrafts.clear();
    selected = entry.selected;
    editingSceneId = entry.sceneId;
    load(entry.project, false);
    scheduleSave();
  }

  undo.onclick = () => { if (!view.dragging && !busy) restore(history.undo(snapshot())); };
  redo.onclick = () => { if (!view.dragging && !busy) restore(history.redo(snapshot())); };
  sceneSelect.onchange = () => {
    if (busy || view.dragging) { sceneSelect.value = editingSceneId; return; }
    editingSceneId = sceneSelect.value;
    load(project, false);
  };
  element('scene-start').onclick = () => {
    if (busy || view.dragging) return;
    edit(draft => { draft.startSceneId = editingSceneId; return selected; });
  };
  element('scene-add').onclick = () => {
    if (busy || view.dragging) return;
    const name = window.prompt('シーン名')?.trim();
    if (!name) return;
    const sceneId = crypto.randomUUID();
    edit(draft => {
      const scene = { id: sceneId, name, activeCameraId: '', nodes: [] };
      scene.activeCameraId = addNode(scene, 'camera');
      addNode(scene, 'light');
      draft.scenes.push(scene);
      return selected;
    });
    if (project.scenes.some(scene => scene.id === sceneId)) {
      editingSceneId = sceneId;
      load(project, false);
    }
  };
  objectName.onchange = () => {
    if (playing || busy || view.dragging) return;
    const name = objectName.value.trim();
    if (!name) { objectName.value = nodes().find(node => node.id === selected)!.name; return; }
    edit(next => {
      editingScene(next).nodes.find(node => node.id === selected)!.name = name;
      return selected;
    });
  };
  parent.onchange = () => {
    if (view.dragging || busy) return;
    edit(next => {
      editingScene(next).nodes.find(node => node.id === selected)!.parentId = parent.value || null;
      return selected;
    });
  };
  element('add').onclick = () => {
    if (!view.dragging && !busy) edit(next => addNode(editingScene(next),
      element<HTMLSelectElement>('add-kind').value as Parameters<typeof addNode>[1]));
  };
  element('duplicate').onclick = () => {
    if (!view.dragging && !busy) edit(next => {
      const scene = editingScene(next);
      const linked = findPrefab(next, scene.id, selected);
      if (linked?.isRoot) return placePrefab(next, scene, linked.definition.id, linked.instance.parentId, linked.instance);
      if (linked) return selected;
      return duplicateSubtree(scene, selected);
    });
  };
  deleteButton.onclick = () => {
    if (view.dragging || busy) return;
    edit(next => {
      const scene = editingScene(next);
      const removed = new Set(subtree(scene, selected).map(node => node.id));
      const parentId = scene.nodes.find(node => node.id === selected)!.parentId;
      scene.nodes = scene.nodes.filter(node => !removed.has(node.id));
      return parentId ?? scene.activeCameraId;
    });
  };
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === 'position'));
    button.onclick = () => {
      if (view.dragging || busy) return;
      for (const candidate of modeButtons) candidate.setAttribute('aria-pressed', String(candidate.dataset.mode === button.dataset.mode));
      view.setMode(button.dataset.mode as Parameters<typeof view.setMode>[0]);
      if (button.closest('#mobile-tools')) setMobilePanel();
    };
  }
  function shortcuts(event: KeyboardEvent) {
    const target = event.target;
    if (!playing && view.dragging && event.code === 'Escape') {
      event.preventDefault();
      load(project, false);
      return;
    }
    if (playing || busy || view.dragging || view.navigating || (target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)))) return;
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
      event.preventDefault();
      (event.shiftKey ? redo : undo).click();
    } else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyY') {
      event.preventDefault();
      redo.click();
    } else if (!event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.code === 'KeyF') {
        event.preventDefault();
        view.focusSelection();
      } else {
        const mode = ({ KeyQ: 'hand', KeyW: 'position', KeyE: 'rotation', KeyR: 'scale' } as Record<string, string>)[event.code];
        if (mode) modeButtons.find(button => button.dataset.mode === mode)?.click();
      }
    }
  }
  window.addEventListener('keydown', shortcuts);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) {
      window.removeEventListener('keydown', shortcuts);
      view.detach();
      debuggerPanel.dispose();
      editorUi?.dispose();
    }
  });

  form.onsubmit = event => {
    event.preventDefault();
    if (view.dragging || busy) return;
    const node = nodes().find(candidate => candidate.id === selected)!;
    const transform = structuredClone(node.transform);
    for (const [key] of fields) {
      transform[key] = ['X', 'Y', 'Z'].map(axis =>
        (form.elements.namedItem(key + axis) as HTMLInputElement).valueAsNumber,
      ) as Transform[typeof key];
    }
    commitTransform(node.id, transform);
  };
  async function prepareRun(target: Project, assets: AssetFiles, signal: AbortSignal,
    progress: (message: string, percent: number) => void) {
    target = runtimeProject(target);
    if (needsCSharp(target)) target = await (await import('./prepare-csharp')).prepareCSharp(target, signal, progress);
    if (!needsCpp(target)) {
      return { project: target, files: assets };
    }
    return (await import('./prepare-cpp')).prepareCpp(target, assets, signal, progress);
  }

  play.onclick = async () => {
    if (view.dragging || busy) return;
    if (playing) { load(project, false); return; }
    if (!applyPending(status)) return;
    busy = true;
    play.disabled = true;
    const controller = new AbortController();
    const abort = () => controller.abort();
    window.addEventListener('pagehide', abort, { once: true });
    try {
      const prepared = await prepareRun(project, selectedFiles(), controller.signal, message => {
        status.textContent = message;
      });
      load(project, true, prepared);
    } catch (error) {
      status.textContent = `再生できません — ${errorMessage(error)}`;
      if (!controller.signal.aborted) runtime.debug.report(errorMessage(error), 'error', undefined, '再生準備・コンパイル');
    } finally {
      window.removeEventListener('pagehide', abort);
      busy = false;
      play.disabled = false;
    }
  };
  function prefabButton(label: string, action: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = () => { if (!busy && !view.dragging && !playing) action(); };
    return button;
  }

  function hasDraftsIn(definitionId: string) {
    pruneDrafts();
    return [...componentDrafts.values()].some(draft =>
      findPrefab(project, draft.sceneId, draft.nodeId)?.definition.id === definitionId);
  }

  function editDefinition(definitionId: string) {
    if (hasDraftsIn(definitionId)) {
      status.textContent = 'このPrefabの未適用の変更を先に適用してください。';
      return;
    }
    const definition = project.prefabs!.definitions.find(item => item.id === definitionId)!;
    openPrefabEditor(definition, project.assets, project.scenes, next => {
      const losses = discardedOverrides(project, next);
      if (losses.length) {
        const descriptions = losses.map(({ instance, change }) => {
          const scene = project.scenes.find(item => item.id === instance.sceneId)!;
          const id = instance.nodes.find(item => item.templateId === change.templateId)?.nodeId;
          return `${scene.name} / ${scene.nodes.find(node => node.id === id)?.name} / ${change.field}`;
        });
        if (!window.confirm('次の上書きが削除されます。\n' + descriptions.join('\n'))) return false;
      }
      const ok = edit(draft => { updatePrefab(draft, next); return selected; });
      if (!ok) throw new Error(status.textContent ?? 'Prefabを更新できません。');
      return ok;
    }, project.input);
  }

  function renderPrefabSelection(linked: ReturnType<typeof findPrefab>) {
    const panel = element('prefab-instance');
    panel.replaceChildren();
    if (!linked) return;
    panel.append(document.createTextNode('Prefab — ' + linked.definition.name),
      prefabButton('Prefabを編集', () => editDefinition(linked.definition.id)),
      prefabButton('リンクを解除', () => {
        if (hasDraftsIn(linked.definition.id)) {
          status.textContent = 'リンク解除の前に、未適用の変更を適用してください。';
          return;
        }
        edit(next => { detachPrefab(next, linked.instance.id); return selected; });
      }));
    const reset = (override?: typeof linked.instance.overrides[number]) => {
      if (hasDraftsIn(linked.definition.id)) {
        status.textContent = '上書きを戻す前に、未適用の変更を適用してください。';
        return;
      }
      edit(next => { resetPrefabOverrides(next, editingScene(next), linked.instance.id, override); return selected; });
    };
    if (linked.instance.overrides.length) panel.append(prefabButton('すべての上書きを戻す', () => reset()));
    for (const change of linked.instance.overrides.filter(item => item.templateId === linked.templateId)) {
      const label = [change.componentType ?? change.group, change.field].join(' / ');
      panel.append(prefabButton(label + 'の上書きを戻す', () => reset(change)));
    }
  }

  function renderPrefabs(query: string) {
    const list = element('prefab-list');
    list.replaceChildren();
    const register = element<HTMLButtonElement>('register-prefab');
    register.onclick = () => {
      if (busy || view.dragging || playing) return;
      pruneDrafts();
      const branch = subtree(editingScene(), selected);
      if (branch.some(node => componentDrafts.has(JSON.stringify([editingSceneId, node.id])))) {
        status.textContent = 'Prefab登録の前に、この階層の変更を適用してください。';
        return;
      }
      const name = window.prompt('Prefab名', nodes().find(node => node.id === selected)?.name)?.trim();
      if (name) edit(next => { registerPrefab(next, editingScene(next), selected, name); return selected; });
    };
    for (const definition of project.prefabs?.definitions ?? []) {
      if (query && !searchText(definition.name).includes(query)) continue;
      const row = document.createElement('div');
      row.className = 'asset-item';
      row.append(document.createTextNode(definition.name),
        prefabButton('配置', () => edit(next => {
          const parent = element<HTMLSelectElement>('prefab-parent').value === 'selected' ? selected : null;
          return placePrefab(next, editingScene(next), definition.id, parent);
        })),
        prefabButton('Prefabを編集', () => editDefinition(definition.id)),
        prefabButton('Prefabを削除', () => {
          const uses = project.prefabs!.instances.filter(instance => instance.definitionId === definition.id);
          if (uses.length) {
            const names = uses.map(instance => {
              const scene = project.scenes.find(item => item.id === instance.sceneId)!;
              const root = instance.nodes.find(entry => entry.templateId === definition.rootId);
              return `${scene.name} / ${scene.nodes.find(node => node.id === root?.nodeId)?.name}`;
            });
            status.textContent = '使用中のPrefabです。\n' + names.join('\n');
            return;
          }
          edit(next => {
            next.prefabs!.definitions = next.prefabs!.definitions.filter(item => item.id !== definition.id);
            return selected;
          });
        }));
      list.append(row);
    }
    if (query && !list.childElementCount) list.textContent = '該当するPrefabがありません。';
  }

  function renderAssets() {
    const list = element('asset-list');
    list.replaceChildren();
    const query = searchText(assetSearch.value);
    renderPrefabs(query);
    for (const asset of project.assets) {
      if (query && ![asset.name, asset.kind, asset.id].some(value => searchText(value).includes(query))) continue;
      const row = document.createElement('div');
      row.className = 'asset-item';
      row.append(document.createTextNode(asset.name));
      row.draggable = true;
      row.ondragstart = event => {
        if (!event.dataTransfer) return;
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('application/x-browser-engine-asset', asset.id);
      };
      if (asset.kind === 'model') {
        const place = document.createElement('button');
        place.textContent = '配置';
        place.onclick = () => {
          if (busy || view.dragging) return;
          edit(draft => {
            const scene = editingScene(draft);
            const id = addNode(scene, 'empty');
            const node = scene.nodes.find(item => item.id === id)!;
            node.name = asset.name;
            node.components = [{ type: 'mesh', primitive: 'model', assetId: asset.id }];
            return id;
          });
        };
        row.append(place);
      }
      const remove = document.createElement('button');
      remove.textContent = '素材を削除';
      remove.disabled = [...project.scenes, ...project.prefabs?.definitions ?? []].some(scene => scene.nodes.some(node =>
        node.components.some(component => ('assetId' in component && component.assetId === asset.id) || ('textureId' in component && component.textureId === asset.id) || ('actions' in component && component.actions?.some(action => action.type === 'sound' && action.assetId === asset.id)))));
      remove.onclick = () => {
        if (busy || view.dragging) return;
        edit(draft => {
          draft.assets = draft.assets.filter(item => item.id !== asset.id);
          return selected;
        }, false);
      };
      row.append(remove);
      list.append(row);
    }
    if (query && !list.childElementCount) list.textContent = '該当する素材がありません。';
  }
  hierarchySearch.oninput = renderHierarchy;
  assetSearch.oninput = renderAssets;
  assetOpen.onchange = async () => {
    const chosen = Array.from(assetOpen.files ?? []);
    assetOpen.value = '';
    if (busy || view.dragging || !chosen.length) return;
    busy = true;
    try {
      let total = Object.values(selectedFiles()).reduce((sum, data) => sum + data.byteLength, 0);
      for (const file of chosen) {
        total += file.size;
        if (total > 190 * 1024 * 1024) throw new Error('素材の合計上限を超えています。');
      }
      const imported: Awaited<ReturnType<typeof readAsset>>[] = [];
      for (const file of chosen) imported.push(await readAsset(file));
      for (const { asset, bytes } of imported) files[asset.sha256] = bytes;
      edit(draft => {
        draft.assets.push(...imported.map(item => item.asset));
        return selected;
      }, false);
    } catch (error) { status.textContent = `素材の取り込みに失敗しました — ${String(error)}`; }
    finally { busy = false; }
  };
  const exportButton = element<HTMLButtonElement>('export-win');
  const cancelExport = element<HTMLButtonElement>('cancel-export');
  const exportStatus = element('export-status');
  const exportResult = element('export-result');
  const progress = element('export-progress');
  const meter = progress.querySelector('progress')!;
  const percent = progress.querySelector('span')!;
  function updateBuild(message: string, value: number) {
    if (exportStatus.textContent !== message) exportStatus.textContent = message;
    meter.value = Math.floor(value);
    percent.textContent = `${meter.value}%`;
  }
  const download = element<HTMLAnchorElement>('export-download');
  const share = element<HTMLButtonElement>('export-share');
  const buildTarget = element<HTMLSelectElement>('build-target');
  let exportUrl: string | undefined;
  let exporting: AbortController | undefined;
  function clearExport() {
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = undefined;
    download.removeAttribute('href');
    share.onclick = null;
    share.hidden = true;
    exportResult.hidden = true;
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) {
      exporting?.abort();
      clearExport();
    }
  });
  cancelExport.onclick = () => exporting?.abort();
  exportButton.onclick = async () => {
    if (exporting || busy || view.dragging) return;
    exportStatus.hidden = false;
    clearExport();
    progress.hidden = true;
    if (!applyPending(exportStatus)) return;
    const controller = new AbortController();
    exporting = controller;
    updateBuild('ビルドの準備中', 0);
    progress.hidden = false;
    exportButton.disabled = true;
    buildTarget.disabled = true;
    const android = buildTarget.value === 'android';
    const exportFilename = android ? 'BrowserEngineGame.apk' : 'BrowserEngineGame-win-x64.zip';
    const format = android ? 'APK' : 'ZIP';
    cancelExport.hidden = false;
    exportStatus.hidden = false;
    const snapshot = project;
    const bytes = selectedFiles();
    try {
      const prepared = await prepareRun(snapshot, bytes, controller.signal, updateBuild);
      const generator = android
        ? (await import('./android-export')).exportAndroid
        : (await import('./windows-export')).exportWindows;
      const result = await generator(prepared.project, prepared.files, controller.signal, updateBuild);
      download.download = exportFilename;
      exportUrl = URL.createObjectURL(result);
      download.href = exportUrl;
      const size = (result.size / (1024 * 1024)).toFixed(1);
      download.textContent = `${format}を保存 (${size} MiB)`;
      exportResult.hidden = false;
      if (navigator.canShare && navigator.share) {
        const shareData = { files: [new File([result], exportFilename, { type: result.type })] };
        if (navigator.canShare(shareData)) {
          share.hidden = false;
          share.onclick = async () => {
            try { await navigator.share(shareData); }
            catch (error) {
              if (!(error instanceof DOMException && error.name === 'AbortError')) {
                exportStatus.textContent = '共有できませんでした。ダウンロード用のリンクを使ってください。';
              }
            }
          };
        }
      }
      updateBuild(`${format}の作成が完了しました`, 100);
    } catch (error) {
      progress.hidden = true;
      if (!controller.signal.aborted) runtime.debug.report(errorMessage(error), 'error', undefined, 'ビルド・コンパイル');
      exportStatus.textContent = controller.signal.aborted ? 'ビルドを中止しました' :
        `ビルド失敗 — ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      exporting = undefined;
      exportButton.disabled = false;
      buildTarget.disabled = false;
      cancelExport.hidden = true;
    }
  };
  element('input-settings').onclick = () => {
    if (busy || playing || view.dragging) return;
    openInputEditor(project.input, input => edit(next => { next.input = input; return selected; }, false));
  };

  element('character-course').onclick = async () => {
    if (busy || playing || view.dragging) return;
    busy = true;
    const previous = snapshot();
    try {
      const { createCharacterCourse } = await import('./character-course');
      const course = createCharacterCourse();
      componentDrafts.clear();
      editingSceneId = course.startSceneId;
      selected = 'actor';
      load(course, false);
      history.record(previous);
      refreshHistory();
      scheduleSave();
    } catch (error) {
      editingSceneId = previous.sceneId;
      selected = previous.selected;
      load(previous.project, false);
      status.textContent = errorMessage(error);
    } finally { busy = false; }
  };

  async function openSample(getSample: () => Promise<{ project: Project; files: AssetFiles }>, selectActor = false) {
    if (busy || playing || view.dragging) return;
    busy = true;
    const previous = snapshot();
    const earlierFiles = files;
    try {
      const sample = await getSample();
      files = { ...files, ...sample.files };
      componentDrafts.clear();
      editingSceneId = sample.project.startSceneId;
      selected = selectActor ? 'actor' : startScene(sample.project).activeCameraId;
      load(sample.project, false);
      history.record(previous);
      refreshHistory();
      scheduleSave();
    } catch (error) {
      files = earlierFiles;
      editingSceneId = previous.sceneId;
      selected = previous.selected;
      load(previous.project, false);
      status.textContent = `サンプルを開けません — ${String(error)}`;
    } finally {
      busy = false;
    }
  }
  element('sample').onclick = () => openSample(async () => (await import('./samples/island')).loadIslandSample());
  element('combat-course').onclick = () => openSample(async () => (await import('./combat-course')).createCombatCourse(), true);

  element('save').onclick = () => {
    try {
      const url = URL.createObjectURL(new Blob([archiveProject(project, files)], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.download = 'game.zip';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { status.textContent = `ZIP保存失敗 — ${String(error)}`; }
  };
  open.onchange = async () => {
    const file = open.files?.[0];
    open.value = '';
    if (!file || busy || view.dragging) return;
    busy = true;
    open.disabled = true;
    play.disabled = true;
    try {
      const isJson = file.name.toLowerCase().endsWith('.json');
      if (file.size > (isJson ? 10 : 200) * 1024 * 1024) throw new Error('ファイルの上限を超えています。');
      const imported = isJson
        ? { project: parseProject(JSON.parse(await file.text())), files: {} }
        : await parseArchive(new Uint8Array(await file.arrayBuffer()));
      if (isJson && imported.project.assets.length) throw new Error('素材があるプロジェクトはZIPで読み込んでください。');
      const previousFiles = files;
      files = imported.files;
      try { componentDrafts.clear(); load(imported.project, false); }
      catch (error) { files = previousFiles; load(project, false); throw error; }
      history.clear();
      refreshHistory();
      scheduleSave();
    } catch (error) {
      status.textContent = `読み込み失敗 — ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      busy = false;
      open.disabled = false;
      play.disabled = false;
    }
  };
  load(initial, false);
  if (!initial.saveId) scheduleSave();
  element('actions').hidden = false;
}
