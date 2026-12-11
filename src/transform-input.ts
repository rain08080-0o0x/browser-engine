export function enableTransformInput(input: HTMLInputElement, sensitivity: number, submit: () => void) {
  let original = input.value;
  let drag: { pointer: number; x: number; value: number; moved: boolean } | undefined;
  input.readOnly = true;

  function startTyping() {
    if (!input.readOnly || drag) return;
    original = input.value;
    input.readOnly = false;
    input.focus();
    input.select();
  }

  function finishTyping(commit: boolean) {
    if (input.readOnly) return;
    const changed = commit && input.validity.valid && input.valueAsNumber !== Number(original);
    if (!changed) input.value = original;
    input.readOnly = true;
    if (changed) submit();
  }

  input.addEventListener('dblclick', startTyping);
  input.addEventListener('blur', () => finishTyping(true));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault();
      if (input.readOnly) startTyping();
      else finishTyping(true);
    } else if (event.key === 'Escape' && (!input.readOnly || drag)) {
      event.preventDefault();
      if (drag) endDrag(false);
      else finishTyping(false);
    }
  });
  input.addEventListener('pointerdown', event => {
    if (!input.readOnly || drag || event.button !== 0) return;
    const value = input.valueAsNumber;
    if (!Number.isFinite(value)) return;
    drag = { pointer: event.pointerId, x: event.clientX, value, moved: false };
    input.setPointerCapture(event.pointerId);
  });
  input.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 3) return;
    drag.moved = true;
    const candidate = drag.value + dx * sensitivity;
    const min = input.min === '' ? -Infinity : Number(input.min);
    const value = Math.max(min, Number(candidate.toFixed(6)));
    if (Number.isFinite(value)) input.value = String(value);
  });

  function endDrag(commit: boolean) {
    if (!drag) return;
    const { pointer, value, moved } = drag;
    drag = undefined;
    if (input.hasPointerCapture(pointer)) input.releasePointerCapture(pointer);
    if (!commit) input.value = String(value);
    else if (moved && input.valueAsNumber !== value) submit();
  }
  input.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return;
    const tap = event.pointerType === 'touch' && !drag.moved;
    endDrag(true);
    if (tap) startTyping();
  });
  input.addEventListener('pointercancel', event => { if (drag?.pointer === event.pointerId) endDrag(false); });
  input.addEventListener('lostpointercapture', event => { if (drag?.pointer === event.pointerId) endDrag(false); });
}
