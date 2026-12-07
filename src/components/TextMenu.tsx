import { useEffect, useState } from 'react';
import { ClipboardPaste, Copy, Redo2, Scissors, TextSelect, Undo2 } from 'lucide-react';
import { t } from '../i18n';
import { canRedo, canUndo, isTextField, redoText, replaceSelection, undoText, type TextField } from '../textUndo';
import { ContextMenu } from './common';

/** Right-click in any text box: Undo, Redo, Cut, Copy, Paste and Select all, on the window's own undo history. */
export function TextMenu({ onNote }: { onNote: (kind: 'info' | 'error', text: string) => void }) {
  const [at, setAt] = useState<{ x: number; y: number; field: TextField } | null>(null);

  useEffect(() => {
    const open = (e: MouseEvent) => {
      const field = e.target;
      if (!isTextField(field) || field.closest('.context-menu')) return;
      e.preventDefault();
      field.focus();
      setAt({ x: e.clientX, y: e.clientY, field });
    };
    document.addEventListener('contextmenu', open);
    return () => document.removeEventListener('contextmenu', open);
  }, []);

  if (!at) return null;
  const { field } = at;
  const editable = !field.readOnly && !field.disabled;
  const selected = field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
  const then = (run: () => void | Promise<void>) => () => {
    field.focus();
    void Promise.resolve(run()).catch(() => onNote('error', t('The clipboard is not available here. Use Ctrl+C, Ctrl+X or Ctrl+V instead.')));
  };

  return (
    <ContextMenu
      x={at.x}
      y={at.y}
      onClose={() => setAt(null)}
      items={[
        { icon: <Undo2 size={14} />, label: t('Undo'), hint: 'Ctrl+Z', disabled: !editable || !canUndo(field), run: then(() => void undoText(field)) },
        { icon: <Redo2 size={14} />, label: t('Redo'), hint: 'Ctrl+Shift+Z', disabled: !editable || !canRedo(field), run: then(() => void redoText(field)) },
        'sep',
        {
          icon: <Scissors size={14} />,
          label: t('Cut'),
          hint: 'Ctrl+X',
          disabled: !editable || !selected,
          run: then(async () => {
            await navigator.clipboard.writeText(selected);
            replaceSelection(field, '');
          }),
        },
        { icon: <Copy size={14} />, label: t('Copy'), hint: 'Ctrl+C', disabled: !selected, run: then(() => navigator.clipboard.writeText(selected)) },
        {
          icon: <ClipboardPaste size={14} />,
          label: t('Paste'),
          hint: 'Ctrl+V',
          disabled: !editable,
          run: then(async () => replaceSelection(field, await navigator.clipboard.readText())),
        },
        'sep',
        { icon: <TextSelect size={14} />, label: t('Select all'), hint: 'Ctrl+A', disabled: !field.value, run: then(() => field.select()) },
      ]}
    />
  );
}
