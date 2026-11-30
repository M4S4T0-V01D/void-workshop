import { useEffect, useState } from 'react';
import { GitBranch, GitMerge, Loader2, Trash2 } from 'lucide-react';
import { call, errorText } from '../api';
import type { Task, WorktreeState } from '../types';
import { ACTIVE } from './common';
import { t, tn } from '../i18n';

/** A worktree task's branch, with Merge and Remove once the task is not working. */
export function WorktreeBar({ task }: { task: Task }) {
  const [state, setState] = useState<WorktreeState | null>(null);
  const [busy, setBusy] = useState<'merge' | 'remove' | null>(null);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const working = ACTIVE.includes(task.state);

  const refresh = () => call<WorktreeState | null>('worktree.status', { taskId: task.id }).then(setState, () => undefined);
  useEffect(() => void refresh(), [task.id, task.state, task.updated_at]);

  const run = async (what: 'merge' | 'remove') => {
    setBusy(what);
    setNote(null);
    try {
      if (what === 'merge') {
        const r = await call<{ merged: boolean }>('worktree.merge', { taskId: task.id });
        setNote({ error: false, text: r.merged ? t('Merged into your checkout.') : t('Nothing new to merge.') });
      } else {
        const r = await call<{ keptBranch: string | null }>('worktree.remove', { taskId: task.id });
        setNote({
          error: false,
          text: r.keptBranch ? t('Worktree removed; the unmerged branch {branch} is kept.', { branch: r.keptBranch }) : t('Worktree removed.'),
        });
      }
    } catch (err) {
      setNote({ error: true, text: errorText(err) });
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  if (!task.worktree) return note ? <div className={`worktree-bar ${note.error ? 'error' : ''}`}>{note.text}</div> : null;
  const pending = state
    ? tn(state.changes, '{n} uncommitted file', '{n} uncommitted files') + ' · ' + tn(state.ahead, '{n} commit to merge', '{n} commits to merge')
    : '';
  return (
    <div className="worktree-bar">
      <GitBranch size={13} />
      <span className="mono" title={task.worktree}>
        {state?.branch ?? task.worktree}
      </span>
      {state && !state.exists && <span className="muted">{t('The worktree folder is gone.')}</span>}
      {state?.exists && <span className="muted">{pending}</span>}
      {note && <span className={note.error ? 'error-text' : 'muted'}>{note.text}</span>}
      <span className="spacer grow" />
      <button
        className="btn small"
        disabled={working || busy !== null || !state?.exists}
        title={working ? t('Wait for the task to finish or stop it first.') : t('Commit what is left and merge the branch into your current branch')}
        onClick={() => window.confirm(t('Merge {branch} into your checkout?', { branch: state?.branch ?? '' })) && void run('merge')}
      >
        {busy === 'merge' ? <Loader2 size={13} className="spin" /> : <GitMerge size={13} />} {t('Merge')}
      </button>
      <button
        className="btn small ghost"
        disabled={working || busy !== null}
        title={t('Delete the worktree folder')}
        onClick={() =>
          window.confirm(
            t(
              'Delete the worktree folder? Uncommitted changes there are lost; the branch is kept unless it is merged. Later messages to this task work in the project folder.',
            ),
          ) && void run('remove')
        }
      >
        {busy === 'remove' ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} {t('Remove')}
      </button>
    </div>
  );
}
