import { acceptCompletion, autocompletion, startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { javascript } from '@codemirror/lang-javascript';
import { indentUnit, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { csharp } from '@codemirror/legacy-modes/mode/clike';
import { EditorState } from '@codemirror/state';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { scriptCompletions, type CompletionOptions } from './script-completion';

const languages = { javascript: javascript(), cpp: cpp(), csharp: StreamLanguage.define(csharp) };
const editorTheme = EditorView.theme({
  '&': { height: '100%', backgroundColor: '#111c2b', color: '#e4edf8' },
  '.cm-scroller': { fontSize: '16px', lineHeight: '1.45' },
  '.cm-content': { padding: '8px 0', caretColor: '#e4edf8' },
  '.cm-gutters': { backgroundColor: '#172335', color: '#9bacc2', borderRight: '1px solid #405574' },
  '.cm-tooltip': { backgroundColor: '#202f44', color: '#e4edf8', borderColor: '#567093' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '5px 8px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#385e89', color: '#fff' },
}, { dark: true });

export function createCodeDialog(nodeName: string, completionOptions: () => CompletionOptions) {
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
  const complete = document.createElement('button');
  complete.type = 'button';
  complete.textContent = '補完候補';
  const surface = document.createElement('div');
  surface.className = 'code-editor';
  const hint = document.createElement('small');
  hint.textContent = '↑↓で候補を選択し、Enter・Tabまたはタップで挿入します。Ctrl+Spaceまたは「補完候補」で開きます。';
  let source = '';
  let editor: EditorView | undefined;

  function resize() {
    if (window.visualViewport) {
      dialog.style.setProperty('--visible-height', window.visualViewport.height + 'px');
      dialog.style.setProperty('--visible-top', window.visualViewport.offsetTop + 'px');
    }
  }
  let viewportListeners: AbortController | undefined;
  open.onclick = () => {
    if (dialog.open) return;
    viewportListeners?.abort();
    editor?.destroy();
    viewportListeners = new AbortController();
    for (const event of ['resize', 'scroll']) {
      window.visualViewport?.addEventListener(event, resize, { signal: viewportListeners.signal });
    }
    resize();
    const options = completionOptions();
    editor = new EditorView({ parent: surface, doc: source, extensions: [
      languages[options.language], editorTheme, lineNumbers(), history(), syntaxHighlighting(oneDarkHighlightStyle),
      indentUnit.of('  '), EditorState.tabSize.of(2),
      EditorView.contentAttributes.of({ 'aria-label': 'ゲームスクリプト', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
      autocompletion({ override: [context => scriptCompletions(context, options)], maxRenderedOptions: 12 }),
      keymap.of([{ key: 'Tab', run: acceptCompletion }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
    ] });
    dialog.showModal();
    editor.focus();
  };
  complete.onclick = () => {
    if (!editor) return;
    editor.focus();
    startCompletion(editor);
  };
  cancel.onclick = () => dialog.close();
  done.onclick = () => {
    if (editor) source = editor.state.doc.toString();
    dialog.close();
  };
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    viewportListeners?.abort();
    editor?.destroy();
    editor = undefined;
    open.focus({ preventScroll: true });
  });
  actions.append(complete, cancel, done);
  header.append(title, actions);
  dialog.append(header, surface, hint);
  return { dialog, open, get value() { return source; }, set value(value: string) { source = value; } };
}
