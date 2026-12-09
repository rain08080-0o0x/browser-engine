export function createHistory<T>(limit = 100) {
  const past: T[] = [];
  const future: T[] = [];
  return {
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    record(previous: T) {
      past.push(previous);
      if (past.length > limit) past.shift();
      future.length = 0;
    },
    undo(current: T) {
      const previous = past.pop();
      if (previous !== undefined) future.push(current);
      return previous;
    },
    redo(current: T) {
      const next = future.pop();
      if (next !== undefined) past.push(current);
      return next;
    },
    clear() {
      past.length = 0;
      future.length = 0;
    },
  };
}
