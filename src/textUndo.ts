/**
 * Undo and redo for every text box in the window. WebKit's own history breaks on React-controlled fields (any
 * value the app sets, or disabling the box while a message sends, wipes it), so the window keeps its own:
 * Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo. Typing is grouped into words, and text the app put in or took out
 * (a sent message, an inserted saved prompt) is a step of its own, so Ctrl+Z right after sending brings it back.
 * The code editor (CodeMirror, not a text box) keeps its own history.
 */

interface Snap {
  value: string;
  start: number;
  end: number;
}

interface History {
  undo: Snap[];
  redo: Snap[];
  /** The field as this history last saw it. */
  last: Snap;
  /** What the last step was, to group typing: 'type', 'delete' or '' (start a new step). */
  kind: string;
  at: number;
}

export type TextField = HTMLTextAreaElement | HTMLInputElement;

const LIMIT = 300;
/** Typing after this pause starts a new step. */
const PAUSE_MS = 1000;
const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'tel', '']);

const histories = new WeakMap<TextField, History>();
let applying = false;

export function isTextField(el: unknown): el is TextField {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && TEXT_INPUTS.has(el.getAttribute('type')?.toLowerCase() ?? '');
}

const snap = (el: TextField): Snap => ({ value: el.value, start: el.selectionStart ?? el.value.length, end: el.selectionEnd ?? el.value.length });

function history(el: TextField): History {
  let h = histories.get(el);
  if (!h) {
    h = { undo: [], redo: [], last: snap(el), kind: '', at: 0 };
    histories.set(el, h);
  }
  return h;
}

/** A value the app set (React, a cleared box after sending) becomes a step of its own. */
function sync(el: TextField, h: History): void {
  if (el.value === h.last.value) return;
  h.undo.push(h.last);
  if (h.undo.length > LIMIT) h.undo.shift();
  h.redo = [];
  h.last = snap(el);
  h.kind = '';
}

/** Sets the value so React's onChange sees it, then puts the caret back. */
function apply(el: TextField, s: Snap): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  applying = true;
  try {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, s.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } finally {
    applying = false;
  }
  try {
    el.setSelectionRange(s.start, s.end);
  } catch {
    /* some input types have no selection */
  }
}

function step(el: TextField, from: 'undo' | 'redo'): boolean {
  if (el.readOnly || el.disabled) return false;
  const h = history(el);
  sync(el, h);
  const to = from === 'undo' ? h.undo : h.redo;
  const s = to.pop();
  if (!s) return false;
  (from === 'undo' ? h.redo : h.undo).push(h.last);
  apply(el, s);
  h.last = snap(el);
  h.kind = '';
  return true;
}

export const undoText = (el: TextField) => step(el, 'undo');
export const redoText = (el: TextField) => step(el, 'redo');

export function canUndo(el: TextField): boolean {
  const h = histories.get(el);
  return !!h && (h.undo.length > 0 || el.value !== h.last.value);
}

export function canRedo(el: TextField): boolean {
  const h = histories.get(el);
  return !!h && h.redo.length > 0 && el.value === h.last.value;
}

/** Forget a field's steps (the box now shows another task's draft). */
export function resetTextUndo(el: TextField | null): void {
  if (el) histories.delete(el);
}

/** Replaces the selection like typing would, as one step (right-click Cut and Paste). */
export function replaceSelection(el: TextField, text: string): void {
  const h = history(el);
  sync(el, h);
  const before = h.last;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const value = el.value.slice(0, start) + text + el.value.slice(end);
  apply(el, { value, start: start + text.length, end: start + text.length });
  h.undo.push(before);
  if (h.undo.length > LIMIT) h.undo.shift();
  h.redo = [];
  h.last = snap(el);
  h.kind = '';
}

function onInput(e: Event): void {
  const el = e.target;
  if (applying || !isTextField(el)) return;
  const h = history(el);
  const ie = e as InputEvent;
  const type = ie.inputType ?? '';
  const kind = type.startsWith('insertText') ? 'type' : type.startsWith('delete') ? 'delete' : '';
  const now = Date.now();
  // A word ends at a space or a new line; the next one is a new step.
  const wordEnd = kind === 'type' && /\s/.test(ie.data ?? '') && !/\s$/.test(h.last.value.slice(0, h.last.start));
  const grouped = kind !== '' && kind === h.kind && now - h.at < PAUSE_MS && !wordEnd;
  if (!grouped) {
    h.undo.push(h.last);
    if (h.undo.length > LIMIT) h.undo.shift();
  }
  h.redo = [];
  h.last = snap(el);
  h.kind = kind;
  h.at = now;
}

function onBeforeInput(e: Event): void {
  const el = e.target;
  if (applying || !isTextField(el)) return;
  const type = (e as InputEvent).inputType;
  // WebKit's own Undo and Redo (from a menu or a shortcut it handled) would fight this history.
  if (type === 'historyUndo' || type === 'historyRedo') {
    e.preventDefault();
    step(el, type === 'historyUndo' ? 'undo' : 'redo');
    return;
  }
  sync(el, history(el));
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey)) return;
  const el = e.target;
  if (!isTextField(el)) return;
  const key = e.key.toLowerCase();
  const undo = key === 'z' && !e.shiftKey;
  const redo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
  if (!undo && !redo) return;
  e.preventDefault();
  step(el, undo ? 'undo' : 'redo');
}

/** Keeps the caret right for the step that typing starts after a click or arrow key. */
function onSelect(e: Event): void {
  const el = e.target;
  if (applying || !isTextField(el)) return;
  const h = histories.get(el);
  if (h && el.value === h.last.value) {
    h.last = snap(el);
    h.kind = '';
  }
}

function onFocus(e: Event): void {
  if (isTextField(e.target)) history(e.target);
}

/** Installs the shortcuts and the history for the whole window; returns the uninstall. */
export function installTextUndo(doc: Document = document): () => void {
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('beforeinput', onBeforeInput, true);
  doc.addEventListener('input', onInput, true);
  doc.addEventListener('select', onSelect, true);
  doc.addEventListener('focusin', onFocus, true);
  return () => {
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('beforeinput', onBeforeInput, true);
    doc.removeEventListener('input', onInput, true);
    doc.removeEventListener('select', onSelect, true);
    doc.removeEventListener('focusin', onFocus, true);
  };
}
