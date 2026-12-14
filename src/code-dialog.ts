export function createCodeDialog(nodeName: string, code: HTMLTextAreaElement) {
  const dialog = document.createElement('dialog');
  dialog.className = 'code-dialog';
  dialog.setAttribute('aria-label', 'コード編集');
  const header = document.createElement('div');
  header.className = 'code-dialog-header';
  const title = document.createElement('strong');
  title.textContent = nodeName + ' のコード';
  const actions = document.createElement('div');
  actions.className = 'code-dialog-actions';
  const open = document.createElement('button');
  open.type = 'button';
  open.textContent = 'コードを開く';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'キャンセル';
  const done = document.createElement('button');
  done.type = 'button';
  done.textContent = '入力を反映';
  const hint = document.createElement('small');
  hint.textContent = '「入力を反映」でインスペクターに戻ります。すぐに保存するには「スクリプトを適用」を押してください。';
  let original = '';

  function resize() {
    if (window.visualViewport) {
      dialog.style.setProperty('--visible-height', window.visualViewport.height + 'px');
      dialog.style.setProperty('--visible-top', window.visualViewport.offsetTop + 'px');
    }
  }
  let viewportListeners: AbortController | undefined;
  open.onclick = () => {
    original = code.value;
    viewportListeners?.abort();
    viewportListeners = new AbortController();
    for (const event of ['resize', 'scroll']) {
      window.visualViewport?.addEventListener(event, resize, { signal: viewportListeners.signal });
    }
    resize();
    dialog.showModal();
    code.focus();
  };
  function cancelEdit() { code.value = original; }
  cancel.onclick = () => { cancelEdit(); dialog.close(); };
  done.onclick = () => dialog.close();
  dialog.addEventListener('cancel', cancelEdit);
  dialog.addEventListener('close', () => {
    viewportListeners?.abort();
    open.focus({ preventScroll: true });
  });
  actions.append(cancel, done);
  header.append(title, actions);
  code.autocapitalize = 'off';
  code.setAttribute('autocorrect', 'off');
  code.setAttribute('wrap', 'off');
  code.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.shiftKey) return;
    event.preventDefault();
    code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end');
  });
  dialog.append(header, code, hint);
  return { dialog, open };
}
