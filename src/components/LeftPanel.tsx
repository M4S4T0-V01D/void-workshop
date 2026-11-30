import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Copy,
  Download,
  File,
  FileLock2,
  Folder,
  FolderOpen,
  Forward,
  GitBranch,
  History,
  MoreHorizontal,
  Package,
  Pencil,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import { call, errorText } from '../api';
import type { DirEntry, Project, Task } from '../types';
import { ACTIVE, StateBadge, formatUsd, timeAgo } from './common';
import { t } from '../i18n';

function TreeNode({
  project,
  entry,
  depth,
  onOpen,
  selected,
}: {
  project: Project;
  entry: DirEntry;
  depth: number;
  onOpen: (rel: string) => void;
  selected: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<DirEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    if (entry.kind !== 'dir') return onOpen(entry.rel);
    if (!open && children === null) {
      try {
        setChildren(await call<DirEntry[]>('project.listDir', { root: project.root, rel: entry.rel }));
      } catch (err) {
        setError(errorText(err));
      }
    }
    setOpen(!open);
  };

  const icon =
    entry.kind === 'dir' ? (
      entry.artifact ? (
        <Package size={14} color="var(--text-dim)" />
      ) : open ? (
        <FolderOpen size={14} color="var(--accent)" />
      ) : (
        <Folder size={14} color="var(--accent)" />
      )
    ) : entry.sensitive ? (
      <FileLock2 size={14} color="var(--warning)" />
    ) : (
      <File size={14} color="var(--text-dim)" />
    );

  return (
    <>
      <div
        className={`tree-row ${entry.artifact || entry.outside ? 'dim' : ''} ${selected === entry.rel ? 'selected' : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => void toggle()}
        title={
          entry.sensitive
            ? t('Sensitive: {reason}', { reason: entry.sensitive })
            : entry.artifact
              ? t('Build/dependency directory (excluded from automatic context)')
              : entry.outside
                ? t('Points outside the project')
                : entry.rel
        }
      >
        {entry.kind === 'dir' ? open ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : <span style={{ width: 12 }} />}
        {icon}
        <span className="name">{entry.name}</span>
      </div>
      {error && <div className="empty-small">{error}</div>}
      {open && children?.map((c) => <TreeNode key={c.rel} project={project} entry={c} depth={depth + 1} onOpen={onOpen} selected={selected} />)}
    </>
  );
}

/** The project's files; clicking one opens it in an editor tab (`selected` is the tab in front). */
export function FileTree({
  project,
  refreshKey,
  selected,
  onOpen,
}: {
  project: Project;
  refreshKey: number;
  selected: string | null;
  onOpen: (rel: string) => void;
}) {
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setEntries(await call<DirEntry[]>('project.listDir', { root: project.root, rel: '' }));
    } catch (err) {
      setError(errorText(err));
    }
  }, [project.root]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <>
      <div className="panel-header">
        <span>{t('Files')}</span>
        <span className="spacer" />
        <button className="icon-btn" title={t('Refresh')} onClick={() => void load()}>
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="panel-body tree">
        {error && <div className="empty-small">{error}</div>}
        {!entries && !error && <div className="empty-small">{t('Loading…')}</div>}
        {entries?.length === 0 && <div className="empty-small">{t('This folder is empty.')}</div>}
        {entries?.map((e) => (
          <TreeNode key={e.rel} project={project} entry={e} depth={0} onOpen={onOpen} selected={selected} />
        ))}
      </div>
    </>
  );
}

type SearchHit = { task: Task; snippet: string | null };

/** What the session list asks the app to do; the rest (pin, rename, archive, export) it does itself. */
export interface SessionActions {
  onContinue: (task: Task) => void;
  onHandoff: (task: Task) => void;
  onFinish: (task: Task) => void;
  onStop: (task: Task) => void;
  onNote: (kind: 'info' | 'error', text: string) => void;
}

type MenuItem = { icon: ReactNode; label: string; hint?: string; disabled?: boolean; danger?: boolean; run: () => void } | 'sep';

/** A right-click menu at the pointer, kept inside the window; Escape, a click elsewhere or scrolling closes it. */
function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);
  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    document.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="context-menu" role="menu" style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="sep" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={it.danger ? 'danger' : ''}
            disabled={it.disabled}
            title={it.hint}
            onClick={() => {
              onClose();
              it.run();
            }}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ),
      )}
    </div>
  );
}

/** Pinned sessions first (latest pin on top), then the newest. */
const byPin = (a: Task, b: Task) => (b.pinned_at ?? 0) - (a.pinned_at ?? 0) || b.created_at - a.created_at;

/**
 * The project's sessions; typing in the search box looks through titles, prompts and messages instead.
 * Right-click (or the ⋯ button) a session to continue, pin, rename, complete, export or archive it.
 */
export function TaskList({
  root,
  tasks,
  activeId,
  onSelect,
  actions,
}: {
  root: string;
  tasks: Task[];
  activeId: string | null;
  onSelect: (id: string) => void;
  actions: SessionActions;
}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ task: Task; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<Task[] | null>(null);
  const q = query.trim();

  useEffect(() => {
    setError(null);
    if (q.length < 2) return setHits(null);
    let stale = false;
    const id = setTimeout(() => {
      call<SearchHit[]>('task.search', { query: q, root })
        .then((r) => !stale && setHits(r))
        .catch((err) => !stale && setError(errorText(err)));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(id);
    };
  }, [q, root]);

  // The archive is fetched on its own; `tasks` changing (an archive or unarchive event) refreshes it.
  useEffect(() => {
    if (!showArchived) return setArchived(null);
    let stale = false;
    call<Task[]>('task.list', { root, archived: true }).then(
      (r) => !stale && setArchived(r),
      (err) => !stale && setError(errorText(err)),
    );
    return () => {
      stale = true;
    };
  }, [showArchived, root, tasks]);

  const closeMenu = useCallback(() => setMenu(null), []);
  const update = (task: Task, patch: { title?: string; pinned?: boolean; archived?: boolean }) =>
    call<Task>('task.update', { taskId: task.id, ...patch }).catch((err) => actions.onNote('error', errorText(err)));
  const exportTask = (task: Task, save: boolean) =>
    call<{ markdown: string; path?: string }>('task.export', { taskId: task.id, save })
      .then(async (r) => {
        if (r.path) return actions.onNote('info', t('Saved to {path}', { path: r.path }));
        await navigator.clipboard.writeText(r.markdown);
        actions.onNote('info', t('Copied as Markdown.'));
      })
      .catch((err) => actions.onNote('error', errorText(err)));

  const itemsFor = (task: Task): MenuItem[] => {
    const working = ACTIVE.includes(task.state);
    const busy = t('Wait for the task to finish or stop it first.');
    return [
      {
        icon: <Play size={13} />,
        label: t('Continue'),
        hint: working ? busy : t('Pick up where this session stopped, in the same conversation'),
        disabled: working,
        run: () => actions.onContinue(task),
      },
      {
        icon: <Forward size={13} />,
        label: t('Continue in a new session'),
        hint: t('Start fresh with a short handoff of this session. Uses far fewer tokens than continuing a long conversation.'),
        run: () => actions.onHandoff(task),
      },
      'sep',
      task.pinned_at
        ? { icon: <PinOff size={13} />, label: t('Unpin'), run: () => void update(task, { pinned: false }) }
        : { icon: <Pin size={13} />, label: t('Pin to top'), disabled: !!task.archived_at, run: () => void update(task, { pinned: true }) },
      { icon: <Pencil size={13} />, label: t('Rename'), run: () => setRenaming(task.id) },
      working
        ? { icon: <Square size={13} />, label: t('Stop'), run: () => actions.onStop(task) }
        : {
            icon: <CheckCircle2 size={13} />,
            label: t('Mark as completed'),
            disabled: task.state === 'completed',
            run: () => actions.onFinish(task),
          },
      'sep',
      {
        icon: <Copy size={13} />,
        label: t('Copy the first prompt'),
        run: () => void navigator.clipboard.writeText(task.prompt).then(() => actions.onNote('info', t('Copied.'))),
      },
      { icon: <ClipboardCopy size={13} />, label: t('Copy as Markdown'), run: () => void exportTask(task, false) },
      { icon: <Download size={13} />, label: t('Save as Markdown'), run: () => void exportTask(task, true) },
      'sep',
      task.archived_at
        ? { icon: <ArchiveRestore size={13} />, label: t('Unarchive'), run: () => void update(task, { archived: false }) }
        : {
            icon: <Archive size={13} />,
            label: t('Archive'),
            hint: working ? busy : t('Hide it from the list; it stays searchable'),
            disabled: working,
            run: () => void update(task, { archived: true }),
          },
    ];
  };

  const list = archived ?? tasks.filter((x) => !x.archived_at).sort(byPin);
  const rows: SearchHit[] = hits ?? list.map((task) => ({ task, snippet: null }));
  const pinnedCount = hits || archived ? 0 : list.filter((x) => x.pinned_at).length;
  const openMenu = (task: Task, x: number, y: number) => setMenu({ task, x, y });

  const row = ({ task, snippet }: SearchHit) => (
    <div
      key={task.id}
      className={`task-row ${task.id === activeId ? 'selected' : ''} ${menu?.task.id === task.id ? 'menu-open' : ''}`}
      onClick={() => renaming !== task.id && onSelect(task.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(task, e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          openMenu(task, r.left + 24, r.top + 24);
        } else if (e.key === 'F2') setRenaming(task.id);
        else if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(task.id);
      }}
      tabIndex={0}
    >
      <span className="title-line">
        {renaming === task.id ? (
          <input
            className="rename"
            autoFocus
            defaultValue={task.title}
            maxLength={200}
            aria-label={t('Session name')}
            onClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                e.currentTarget.value = task.title;
                e.currentTarget.blur();
              }
            }}
            onBlur={(e) => {
              const title = e.currentTarget.value.trim();
              setRenaming(null);
              if (title && title !== task.title) void update(task, { title });
            }}
          />
        ) : (
          <span className="title" title={task.prompt}>
            {task.pinned_at && <Pin size={11} className="pin-icon" aria-label={t('Pinned')} />}
            {task.worktree && <GitBranch size={11} className="worktree-icon" aria-label={t('Worktree')} />}
            {task.title}
          </span>
        )}
        <button
          className="icon-btn row-more"
          title={t('More')}
          aria-label={t('More')}
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            openMenu(task, r.right, r.bottom);
          }}
        >
          <MoreHorizontal size={13} />
        </button>
      </span>
      {snippet && <span className="snippet">{snippet}</span>}
      <span className="meta">
        <StateBadge state={task.state} />
        <span>{t('{cost} est.', { cost: formatUsd(task.cost_usd) })}</span>
        <span>{timeAgo(task.created_at)}</span>
      </span>
    </div>
  );

  return (
    <>
      <div className="panel-header">
        <History size={13} />
        <span>{showArchived ? t('Archived') : t('Sessions')}</span>
        <span className="spacer" />
        <span className="task-search">
          <Search size={12} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            placeholder={t('Search')}
            aria-label={t('Search sessions')}
            spellCheck={false}
          />
          {query && (
            <button className="icon-btn" onClick={() => setQuery('')} aria-label={t('Clear search')}>
              <X size={11} />
            </button>
          )}
        </span>
        <button
          className={`icon-btn ${showArchived ? 'active' : ''}`}
          title={showArchived ? t('Back to sessions') : t('Show archived sessions')}
          aria-pressed={showArchived}
          onClick={() => setShowArchived((v) => !v)}
        >
          <Archive size={13} />
        </button>
      </div>
      <div className="panel-body">
        {error && <div className="empty-small">{error}</div>}
        {!hits && !archived && list.length === 0 && <div className="empty-small">{t('No sessions yet for this project.')}</div>}
        {!hits && archived?.length === 0 && <div className="empty-small">{t('No archived sessions.')}</div>}
        {hits?.length === 0 && <div className="empty-small">{t('No sessions mention “{query}”.', { query: q })}</div>}
        {pinnedCount > 0 && <div className="task-group">{t('Pinned')}</div>}
        {rows.slice(0, pinnedCount).map(row)}
        {pinnedCount > 0 && pinnedCount < rows.length && <div className="task-group">{t('Recent')}</div>}
        {rows.slice(pinnedCount).map(row)}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={itemsFor(menu.task)} onClose={closeMenu} />}
    </>
  );
}
