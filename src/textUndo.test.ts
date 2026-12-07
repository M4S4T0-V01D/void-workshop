import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canRedo, canUndo, installTextUndo, redoText, replaceSelection, resetTextUndo, undoText } from './textUndo';

let uninstall: () => void;
let box: HTMLTextAreaElement;

/** Types like a keyboard would: the value changes, then an input event says how. */
function type(text: string) {
  for (const ch of text) {
    const at = box.selectionStart;
    box.value = box.value.slice(0, at) + ch + box.value.slice(box.selectionEnd);
    box.setSelectionRange(at + 1, at + 1);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: ch === '\n' ? 'insertLineBreak' : 'insertText', data: ch }));
  }
}

const key = (k: string, mods: KeyboardEventInit = { ctrlKey: true }) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
  box.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(() => {
  uninstall = installTextUndo();
  box = document.createElement('textarea');
  document.body.append(box);
  box.focus();
});

afterEach(() => {
  uninstall();
  box.remove();
  vi.useRealTimers();
});

describe('text undo', () => {
  it('undoes and redoes typing a word at a time', () => {
    type('hello world');
    expect(key('z')).toBe(true);
    expect(box.value).toBe('hello');
    key('z');
    expect(box.value).toBe('');
    expect(canUndo(box)).toBe(false);
    key('z', { ctrlKey: true, shiftKey: true });
    expect(box.value).toBe('hello');
    key('y');
    expect(box.value).toBe('hello world');
    expect(canRedo(box)).toBe(false);
  });

  it('starts a new step after a pause', () => {
    vi.useFakeTimers();
    type('ab');
    vi.advanceTimersByTime(1500);
    type('cd');
    undoText(box);
    expect(box.value).toBe('ab');
  });

  it('brings back text the app cleared (a sent message) and tells React', () => {
    const changed = vi.fn();
    box.addEventListener('input', changed);
    type('send me');
    box.value = '';
    changed.mockClear();
    key('z');
    expect(box.value).toBe('send me');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('new typing drops the redo steps', () => {
    type('one two');
    undoText(box);
    type('x');
    expect(redoText(box)).toBe(false);
    expect(box.value).toBe('onex');
  });

  it('pastes and cuts as one step', () => {
    type('abc');
    box.setSelectionRange(1, 2);
    replaceSelection(box, 'XYZ');
    expect(box.value).toBe('aXYZc');
    expect(box.selectionStart).toBe(4);
    undoText(box);
    expect(box.value).toBe('abc');
  });

  it('leaves other shortcuts, password fields and IME composition alone', () => {
    type('abc');
    expect(key('b')).toBe(false);
    expect(key('z', { ctrlKey: true, isComposing: true })).toBe(false);
    const secret = document.createElement('input');
    secret.type = 'password';
    document.body.append(secret);
    const e = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    secret.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    secret.remove();
  });

  it('forgets the steps when the box shows another draft', () => {
    type('task one');
    resetTextUndo(box);
    box.value = 'task two';
    box.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(undoText(box)).toBe(false);
    expect(box.value).toBe('task two');
  });
});
