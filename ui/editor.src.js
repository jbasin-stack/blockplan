import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
const L = {
  js: javascript,
  mjs: javascript,
  ts: () => javascript({ typescript: true }),
  tsx: () => javascript({ typescript: true, jsx: true }),
  jsx: () => javascript({ jsx: true }),
  py: python,
  html,
  htm: html,
  svg: html,
  css,
  json,
  md: markdown,
};
export function make(el, name, text, onChange, onSave, dark) {
  const l = L[name.split('.').pop().toLowerCase()];
  return new EditorView({
    parent: el,
    state: EditorState.create({
      doc: text,
      extensions: [
        keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (onSave(), true) }]),
        basicSetup,
        ...(dark ? [oneDark] : []),
        ...(l ? [l()] : []),
        EditorView.updateListener.of(u => u.docChanged && onChange()),
        EditorView.contentAttributes.of({ 'aria-label': name }),
      ],
    }),
  });
}
export function go(v, n) {
  const l = v.state.doc.line(Math.max(1, Math.min(n, v.state.doc.lines)));
  v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
  v.focus();
}
export function set(v, text) {
  const at = Math.min(v.state.selection.main.head, text.length);
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, selection: { anchor: at } });
}
