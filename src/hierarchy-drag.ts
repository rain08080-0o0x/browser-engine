import type { HierarchyDrop } from './scene-edit';

export function enableHierarchyDrag(
  list: HTMLElement, root: HTMLElement,
  canStart: () => boolean, canDrop: (id: string, drop: HierarchyDrop) => boolean,
  move: (id: string, drop: HierarchyDrop) => void,
) {
  let source: string | undefined;
  let marker: HTMLElement | undefined;
  function clear() {
    marker?.removeAttribute('data-drop');
    marker = undefined;
  }
  function reset() {
    clear();
    source = undefined;
    list.classList.remove('hierarchy-dragging');
  }
  function resolve(event: DragEvent): { element: HTMLElement; drop: HierarchyDrop } | undefined {
    if (!(event.target instanceof Element)) return;
    if (root.contains(event.target) || event.target === root) return { element: root, drop: { kind: 'root' } };
    const row = event.target.closest<HTMLElement>('.hierarchy-row');
    const targetId = row?.dataset.nodeId;
    if (!row || !targetId || !list.contains(row)) return;
    const bounds = row.getBoundingClientRect();
    const fraction = (event.clientY - bounds.top) / bounds.height;
    const kind = fraction < 0.25 ? 'before' : fraction > 0.75 ? 'after' : 'inside';
    return { element: row, drop: { kind, targetId } };
  }
  list.addEventListener('dragstart', event => {
    const button = event.target instanceof Element && event.target.closest<HTMLElement>('.hierarchy-node');
    if (!button || !canStart() || !event.dataTransfer) { event.preventDefault(); return; }
    source = button.dataset.nodeId;
    if (!source) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = 'copyMove';
    event.dataTransfer.setData('application/x-browser-engine-node', source);
    event.dataTransfer.setData('text/plain', source);
    list.classList.add('hierarchy-dragging');
  });
  for (const zone of [list, root]) {
    zone.addEventListener('dragover', event => {
      const target = source && resolve(event);
      if (!source || !target || !canDrop(source, target.drop)) { clear(); return; }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      if (marker !== target.element) clear();
      marker = target.element;
      marker.dataset.drop = target.drop.kind;
    });
    zone.addEventListener('dragleave', event => {
      if (!(event.relatedTarget instanceof Node) || !zone.contains(event.relatedTarget)) clear();
    });
    zone.addEventListener('drop', event => {
      const id = source;
      const target = id && resolve(event);
      reset();
      if (!id || !target || !canDrop(id, target.drop)) return;
      event.preventDefault();
      move(id, target.drop);
    });
  }
  list.addEventListener('dragend', reset);
  return reset;
}
