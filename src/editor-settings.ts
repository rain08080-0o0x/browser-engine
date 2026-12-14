const autoApplyKey = 'browser-engine.auto-apply-before-run';

export const editorSettings = {
  get autoApplyBeforeRun() {
    try { return localStorage.getItem(autoApplyKey) !== 'false'; }
    catch { return true; }
  },
  set autoApplyBeforeRun(value: boolean) {
    localStorage.setItem(autoApplyKey, String(value));
  },
};
