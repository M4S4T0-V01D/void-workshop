import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUp,
  BookMarked,
  Brain,
  Check,
  ChevronUp,
  CircleUser,
  ClipboardList,
  FilePen,
  Gauge,
  GitBranch,
  Hand,
  KeyRound,
  ListPlus,
  Loader2,
  Rabbit,
  Sparkles,
  Square,
  UserCog,
  Zap,
  X,
} from 'lucide-react';
import { PROVIDER_LABEL, type AgentMode, type AnthropicAuth, type ContextInfo, type Effort, type ListedProfile, type ModelEntry, type Profile, type Provider, type SavedPrompt } from '../types';
import { GROUP_LABEL, PROFILE_GROUPS, profileName } from '../profiles';
import { formatTokens } from './common';
import { MODE_LABEL } from '../timeline';
import { call, errorText } from '../api';
import { MAX_PICTURES, isPicture, preparePicture } from '../pictures';
import { locale, msg, t } from '../i18n';
import { resetTextUndo } from '../textUndo';

/** A picture waiting to go with the next message. */
interface Attachment {
  key: number;
  name: string;
  preview: string;
  imageId: string | null;
  error: string | null;
}

export const MODES: Array<{ id: AgentMode; icon: ReactNode; hint: string }> = [
  { id: 'ask', icon: <Hand size={14} />, hint: msg('Approve every file change and command') },
  { id: 'auto-edit', icon: <FilePen size={14} />, hint: msg('File changes apply without asking; commands still ask') },
  { id: 'auto', icon: <Zap size={14} />, hint: msg('Changes and sandboxed commands run without asking. Blocked commands stay blocked') },
  { id: 'plan', icon: <ClipboardList size={14} />, hint: msg('Read-only: explore and propose a plan for you to approve') },
];

/** The Claude plan / API key switch. `using` differs from `value` while a fallback is in effect. */
export interface AccountSwitch {
  value: AnthropicAuth;
  using: AnthropicAuth | null;
  options: Array<{ id: AnthropicAuth; label: string; sub: string; usable: boolean }>;
  onChange: (a: AnthropicAuth) => void;
  onManage: () => void;
}

/** The agent profile a new task starts with. */
export interface ProfilePick {
  /** undefined: the project's (or the default) profile; '' none. */
  value: string | undefined;
  /** The profile a new task gets when value is undefined ('' = none). */
  fallback: string;
  profiles: ListedProfile[];
  builtins: Profile[];
  onChange: (id: string | undefined) => void;
  onManage: () => void;
}

/** Saved prompts: /name in the box (or the pill) puts one in. */
export interface SavedPrompts {
  items: SavedPrompt[];
  onManage: () => void;
}

/** The saved prompts a lone "/word" in the box matches, or null when the box holds something else. */
export function slashMatches(text: string, items: SavedPrompt[]): SavedPrompt[] | null {
  const m = /^\/([a-z0-9_-]*)$/i.exec(text);
  if (!m) return null;
  const q = m[1]!.toLowerCase();
  return items.filter((p) => p.name.startsWith(q)).concat(items.filter((p) => !p.name.startsWith(q) && p.name.includes(q)));
}

/** Effort and fast mode (Anthropic only); both apply to a running session immediately. */
export interface Tuning {
  effort: Effort | null;
  onEffortChange: (e: Effort | null) => void;
  fast: boolean;
  onFastChange: (on: boolean) => void;
}

const EFFORTS: Array<{ id: Effort | null; label: string; hint: string }> = [
  { id: null, label: msg('Default'), hint: msg("The model's default") },
  { id: 'low', label: msg('Low'), hint: msg('Fastest, fewest thinking tokens') },
  { id: 'medium', label: msg('Medium'), hint: msg('Good for routine edits') },
  { id: 'high', label: msg('High'), hint: msg('More thinking for harder problems') },
  { id: 'xhigh', label: msg('Extra high'), hint: msg('Slower; for tricky bugs and design') },
  { id: 'max', label: msg('Max'), hint: msg('Slowest and most tokens') },
];

const AUTH_ICON: Record<AnthropicAuth, ReactNode> = { subscription: <CircleUser size={13} />, 'api-key': <KeyRound size={13} /> };

export const nextMode = (m: AgentMode): AgentMode => MODES[(MODES.findIndex((x) => x.id === m) + 1) % MODES.length]!.id;

/** A pill button that opens a menu above itself (the composer sits at the bottom of the window). */
function Dropdown({
  trigger,
  title,
  className,
  children,
}: {
  trigger: ReactNode;
  title: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="dropdown" ref={ref}>
      <button type="button" className={`pill ${className ?? ''} ${open ? 'open' : ''}`} title={title} onClick={() => setOpen(!open)}>
        {trigger}
        <ChevronUp size={12} className="chev" />
      </button>
      {open && <div className="dropdown-menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function Composer({
  mode,
  onModeChange,
  model,
  provider,
  models,
  onModelChange,
  onManageModels,
  account,
  profile,
  worktree,
  saved,
  tuning,
  context,
  onCompact,
  canQueue,
  running,
  blocked,
  placeholder,
  hint,
  draftKey,
  lastSent,
  onSubmit,
  onStop,
}: {
  mode: AgentMode;
  onModeChange: (m: AgentMode) => void;
  model: string | null;
  provider: Provider;
  /** Model lists by provider; picking one from another provider moves the chat to it. */
  models: Array<{ provider: Provider; models: ModelEntry[] }>;
  onModelChange: (id: string, provider: Provider) => void;
  onManageModels: () => void;
  account: AccountSwitch | null;
  /** Shown for a new task only. */
  profile: ProfilePick | null;
  /** New task in a Git repository: work in a separate worktree. */
  worktree: { on: boolean; onChange: (on: boolean) => void } | null;
  saved: SavedPrompts | null;
  tuning: Tuning | null;
  context: ContextInfo | null;
  /** Set when compacting is possible right now. */
  onCompact: (() => void) | null;
  /** While the agent works, Enter queues the message instead of being blocked. */
  canQueue: boolean;
  /** Whose draft the box shows (the task's id, or "new"): each task keeps its own unsent text. */
  draftKey: string;
  /** The last message sent in this task: Up in an empty box brings it back. */
  lastSent: string | null;
  running: boolean;
  blocked: boolean;
  placeholder: string;
  hint: string;
  onSubmit: (text: string, imageIds: string[]) => Promise<boolean>;
  onStop: () => void;
}) {
  const [text, setText] = useState(() => loadDrafts()[draftKey] ?? '');
  const [busy, setBusy] = useState(false);
  const [pictures, setPictures] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const nextKey = useRef(0);
  const uploading = pictures.some((p) => !p.imageId && !p.error);
  const [slashAt, setSlashAt] = useState(0);
  const [slashClosed, setSlashClosed] = useState(false);
  const slash = saved && !slashClosed ? slashMatches(text, saved.items) : null;
  const shownKey = useRef(draftKey);
  /** Pictures waiting in other tasks' drafts (until the window closes). */
  const pictureDrafts = useRef(new Map<string, Attachment[]>());

  useEffect(() => {
    if (shownKey.current === draftKey) saveDraft(draftKey, text);
  }, [text, draftKey]);

  // Another task: put this draft away and show that task's.
  useEffect(() => {
    if (shownKey.current === draftKey) return;
    if (pictures.length) pictureDrafts.current.set(shownKey.current, pictures);
    shownKey.current = draftKey;
    setText(loadDrafts()[draftKey] ?? '');
    setPictures(pictureDrafts.current.get(draftKey) ?? []);
    pictureDrafts.current.delete(draftKey);
    setSlashAt(0);
    setSlashClosed(false);
    resetTextUndo(area.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of task moves the draft
  }, [draftKey]);

  /** Put a saved prompt in: it replaces a "/word", otherwise it goes after the text. */
  const insert = (p: SavedPrompt) => {
    setText((cur) => (/^\/[a-z0-9_-]*$/i.test(cur) || !cur.trim() ? p.text : `${cur.trimEnd()}\n\n${p.text}`));
    setSlashAt(0);
    area.current?.focus();
  };

  const dropPicture = (key: number) =>
    setPictures((ps) => {
      const gone = ps.find((p) => p.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return ps.filter((p) => p.key !== key);
    });

  /** Pictures pasted or dropped in: shown right away, uploaded (scaled down to fit) in the background. */
  const addPictures = (files: File[]) => {
    const room = MAX_PICTURES - pictures.length;
    for (const file of files.filter(isPicture).slice(0, Math.max(0, room))) {
      const key = ++nextKey.current;
      setPictures((ps) => [...ps, { key, name: file.name || t('Pasted picture'), preview: URL.createObjectURL(file), imageId: null, error: null }]);
      preparePicture(file)
        .then((data) => call<{ imageId: string }>('image.upload', { data }))
        .then(
          (r) => setPictures((ps) => ps.map((p) => (p.key === key ? { ...p, imageId: r.imageId } : p))),
          (err) => setPictures((ps) => ps.map((p) => (p.key === key ? { ...p, error: errorText(err) } : p))),
        );
    }
  };

  // Grow with the text up to a limit, like an editor chat box.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [text]);

  const submit = async () => {
    const t = text.trim();
    if (!t || busy || uploading || (running && !canQueue) || blocked) return;
    setBusy(true);
    const key = draftKey;
    const sent = pictures;
    const ok = await onSubmit(
      t,
      pictures.flatMap((p) => (p.imageId ? [p.imageId] : [])),
    );
    setBusy(false);
    if (ok) {
      // A new task changes the key while it starts: the sent text leaves the draft it was typed in.
      saveDraft(key, '');
      for (const p of sent) URL.revokeObjectURL(p.preview);
      if (shownKey.current === key) {
        setText('');
        setPictures([]);
      } else if (pictureDrafts.current.get(key) === sent) {
        pictureDrafts.current.delete(key);
      }
    }
  };

  const current = MODES.find((m) => m.id === mode)!;
  const modelName = models.find((g) => g.provider === provider)?.models.find((m) => m.id === model)?.displayName ?? model ?? t('Choose model');
  const groups = models.filter((g) => g.models.length > 0);

  return (
    <div
      className={`composer-box mode-${mode}${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        setDragging(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        addPictures([...e.dataTransfer.files]);
      }}
    >
      {pictures.length > 0 && (
        <div className="composer-pictures">
          {pictures.map((p) => (
            <div key={p.key} className={`composer-picture${p.error ? ' bad' : ''}`} title={p.error ?? p.name}>
              <img src={p.preview} alt={p.name} />
              {!p.imageId && !p.error && <Loader2 size={14} className="spin" />}
              <button className="btn small ghost" onClick={() => dropPicture(p.key)} title={t('Remove')} aria-label={t('Remove {name}', { name: p.name })}>
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
      {slash && (
        <div className="slash-menu" role="listbox" aria-label={t('Saved prompts')}>
          {slash.length === 0 && <div className="sub pad">{t('No saved prompt starts with that. Manage them in Settings → Instructions & profiles.')}</div>}
          {slash.map((p, i) => (
            <button
              key={p.name}
              role="option"
              aria-selected={i === Math.min(slashAt, slash.length - 1)}
              className={i === Math.min(slashAt, slash.length - 1) ? 'selected' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(p)}
            >
              <span className="mono">/{p.name}</span>
              <span className="sub">{p.text.split('\n')[0]}</span>
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={area}
        className="composer-input"
        rows={2}
        placeholder={placeholder}
        value={text}
        disabled={busy}
        autoFocus
        onChange={(e) => {
          setText(e.target.value);
          setSlashAt(0);
          setSlashClosed(false);
        }}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter(isPicture);
          if (!files.length) return;
          e.preventDefault();
          addPictures(files);
        }}
        onKeyDown={(e) => {
          if (slash?.length) {
            const pick = slash[Math.min(slashAt, slash.length - 1)]!;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setSlashAt((i) => (Math.min(i, slash.length - 1) + (e.key === 'ArrowDown' ? 1 : slash.length - 1)) % slash.length);
              return;
            }
            if ((e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) || (e.key === 'Tab' && !e.shiftKey)) {
              e.preventDefault();
              insert(pick);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setSlashClosed(true);
              return;
            }
          }
          if (e.key === 'ArrowUp' && !text && lastSent && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
            e.preventDefault();
            setText(lastSent);
            requestAnimationFrame(() => area.current?.setSelectionRange(lastSent.length, lastSent.length));
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          } else if (e.key === 'Tab' && e.shiftKey) {
            e.preventDefault();
            onModeChange(nextMode(mode));
          }
        }}
      />
      <div className="composer-bar">
        <Dropdown
          title={t('Mode (Shift+Tab to cycle)')}
          className={`mode-pill mode-${mode}`}
          trigger={
            <>
              {current.icon} {t(MODE_LABEL[mode])}
            </>
          }
        >
          {(close) =>
            MODES.map((m) => (
              <button
                key={m.id}
                className={m.id === mode ? 'selected' : ''}
                onClick={() => {
                  close();
                  onModeChange(m.id);
                }}
              >
                <span className={`mode-icon mode-${m.id}`}>{m.icon}</span>
                <span className="grow">
                  <span className="label">{t(MODE_LABEL[m.id])}</span>
                  <span className="sub">{t(m.hint)}</span>
                </span>
                {m.id === mode && <Check size={14} />}
              </button>
            ))
          }
        </Dropdown>
        <Dropdown
          title={t('Model')}
          trigger={
            <>
              <Sparkles size={13} /> {modelName}
            </>
          }
        >
          {(close) => (
            <>
              {groups.length === 0 && <div className="sub pad">{t('No models loaded. Verify your key in Settings.')}</div>}
              {groups.map((g) => (
                <Fragment key={g.provider}>
                  {groups.length > 1 && <div className="sub pad">{PROVIDER_LABEL[g.provider]}</div>}
                  {g.models.map((m) => {
                    const selected = g.provider === provider && m.id === model;
                    return (
                      <button
                        key={m.id}
                        className={selected ? 'selected' : ''}
                        onClick={() => {
                          close();
                          onModelChange(m.id, g.provider);
                        }}
                      >
                        <span className="grow">
                          <span className="label">{m.displayName}</span>
                          <span className="sub mono">{m.id}</span>
                        </span>
                        {selected && <Check size={14} />}
                      </button>
                    );
                  })}
                </Fragment>
              ))}
              <button
                className="manage"
                onClick={() => {
                  close();
                  onManageModels();
                }}
              >
                {t('Model settings…')}
              </button>
            </>
          )}
        </Dropdown>
        {profile && <ProfileDropdown pick={profile} />}
        {worktree && (
          <button
            type="button"
            className={`pill ${worktree.on ? 'worktree-pill' : ''}`}
            aria-pressed={worktree.on}
            title={t('Work in a separate Git worktree, so this task does not touch your checkout or other tasks. Merge it when it is done.')}
            onClick={() => worktree.onChange(!worktree.on)}
          >
            <GitBranch size={13} /> {worktree.on ? t('Worktree') : t('Here')}
          </button>
        )}
        {saved && (
          <Dropdown title={t('Saved prompts (type / in the box)')} trigger={<BookMarked size={13} />}>
            {(close) => (
              <>
                {saved.items.length === 0 && <div className="sub pad">{t('No saved prompts yet.')}</div>}
                {saved.items.map((p) => (
                  <button
                    key={p.name}
                    onClick={() => {
                      close();
                      insert(p);
                    }}
                  >
                    <span className="grow">
                      <span className="label mono">/{p.name}</span>
                      <span className="sub">{p.text.split('\n')[0]}</span>
                    </span>
                  </button>
                ))}
                <button
                  className="manage"
                  onClick={() => {
                    close();
                    saved.onManage();
                  }}
                >
                  {t('Manage saved prompts…')}
                </button>
              </>
            )}
          </Dropdown>
        )}
        {account && (
          <Dropdown
            title={
              account.using && account.using !== account.value
                ? t('Using {using} while {chosen} is unavailable', {
                    using: account.options.find((o) => o.id === account.using)?.label ?? '',
                    chosen: account.options.find((o) => o.id === account.value)?.label ?? '',
                  })
                : t('Pay with your Claude plan or your API key')
            }
            className={account.using && account.using !== account.value ? 'warn' : ''}
            trigger={
              <>
                {AUTH_ICON[account.using ?? account.value]} {account.options.find((o) => o.id === (account.using ?? account.value))?.label}
                {account.using && account.using !== account.value && ` ${t('(fallback)')}`}
              </>
            }
          >
            {(close) => (
              <>
                {account.options.map((o) => (
                  <button
                    key={o.id}
                    className={o.id === account.value ? 'selected' : ''}
                    onClick={() => {
                      close();
                      account.onChange(o.id);
                    }}
                  >
                    <span className="mode-icon">{AUTH_ICON[o.id]}</span>
                    <span className="grow">
                      <span className="label">{o.label}</span>
                      <span className="sub">{o.sub}</span>
                    </span>
                    {o.id === account.value && <Check size={14} />}
                  </button>
                ))}
                <button
                  className="manage"
                  onClick={() => {
                    close();
                    account.onManage();
                  }}
                >
                  {t('Sign-in & key settings…')}
                </button>
              </>
            )}
          </Dropdown>
        )}
        {tuning && (
          <Dropdown
            title={t('Effort: how much the model thinks (applies immediately)')}
            trigger={
              <>
                <Brain size={13} /> {t(EFFORTS.find((e) => e.id === tuning.effort)?.label ?? 'Default')}
              </>
            }
          >
            {(close) =>
              EFFORTS.map((e) => (
                <button
                  key={e.label}
                  className={e.id === tuning.effort ? 'selected' : ''}
                  onClick={() => {
                    close();
                    tuning.onEffortChange(e.id);
                  }}
                >
                  <span className="grow">
                    <span className="label">{t(e.label)}</span>
                    <span className="sub">{t(e.hint)}</span>
                  </span>
                  {e.id === tuning.effort && <Check size={14} />}
                </button>
              ))
            }
          </Dropdown>
        )}
        {tuning && (
          <button
            type="button"
            className={`pill ${tuning.fast ? 'warn' : ''}`}
            title={
              tuning.fast
                ? t('Fast mode is on: faster output at a higher price (extra usage on a Claude plan). Click to turn off.')
                : t('Fast mode: faster output at a higher price (extra usage on a Claude plan)')
            }
            onClick={() => tuning.onFastChange(!tuning.fast)}
          >
            <Rabbit size={13} /> {tuning.fast ? t('Fast on') : t('Fast')}
          </button>
        )}
        <span className="hint grow">{hint}</span>
        {context && context.max > 0 && (
          <button
            type="button"
            className={`pill ctx ${context.tokens / context.max > 0.8 ? 'warn' : ''}`}
            disabled={!onCompact}
            title={`${t('Context: {used} of {max} tokens. Every step re-sends it, so a smaller context is cheaper and faster.', {
              used: context.tokens.toLocaleString(locale()),
              max: context.max.toLocaleString(locale()),
            })} ${onCompact ? t('Click to compact (summarise) the conversation now.') : t('Compacting is possible when the agent is idle.')}`}
            onClick={() => onCompact?.()}
          >
            <Gauge size={13} /> {formatTokens(context.tokens)} / {formatTokens(context.max)}
          </button>
        )}
        {running && (
          <button className="send stop" onClick={onStop} title={t('Stop the agent')}>
            <Square size={13} fill="currentColor" />
          </button>
        )}
        {(!running || canQueue) && (
          <button
            className="send"
            onClick={() => void submit()}
            disabled={!text.trim() || busy || blocked}
            title={running ? t('Queue: sent when the agent finishes (Enter)') : t('Send (Enter)')}
          >
            {busy ? <Loader2 size={15} className="spin" /> : running ? <ListPlus size={16} /> : <ArrowUp size={16} />}
          </button>
        )}
      </div>
    </div>
  );
}

function ProfileDropdown({ pick }: { pick: ProfilePick }) {
  const id = pick.value ?? pick.fallback;
  const current = pick.profiles.find((p) => p.id === id);
  const name = (p: ListedProfile) => profileName(p, pick.builtins);
  const choose = (close: () => void, v: string | undefined) => {
    close();
    pick.onChange(v);
  };
  return (
    <Dropdown title={t('Agent profile for this task')} className={current ? 'profile-pill' : ''} trigger={<><UserCog size={13} /> {current ? name(current) : t('No profile')}</>}>
      {(close) => (
        <>
          {pick.fallback && (
            <button className={pick.value === undefined ? 'selected' : ''} onClick={() => choose(close, undefined)}>
              <span className="grow">
                <span className="label">{t('Project default')}</span>
                <span className="sub">{name(pick.profiles.find((p) => p.id === pick.fallback) ?? { id: pick.fallback, name: pick.fallback, builtin: false } as ListedProfile)}</span>
              </span>
              {pick.value === undefined && <Check size={14} />}
            </button>
          )}
          <button className={id === '' ? 'selected' : ''} onClick={() => choose(close, '')}>
            <span className="grow">
              <span className="label">{t('No profile')}</span>
            </span>
            {id === '' && <Check size={14} />}
          </button>
          {PROFILE_GROUPS.map((g) => {
            const of = pick.profiles.filter((p) => p.group === g);
            if (!of.length) return null;
            return (
              <div key={g}>
                <div className="sub pad">{t(GROUP_LABEL[g])}</div>
                {of.map((p) => (
                  <button key={p.id} className={pick.value === p.id ? 'selected' : ''} onClick={() => choose(close, p.id)}>
                    <span className="grow">
                      <span className="label">{name(p)}</span>
                      <span className="sub">{p.instructions.split('\n')[0]?.replace(/^- /, '')}</span>
                    </span>
                    {pick.value === p.id && <Check size={14} />}
                  </button>
                ))}
              </div>
            );
          })}
          <button
            className="manage"
            onClick={() => {
              close();
              pick.onManage();
            }}
          >
            {t('Manage profiles…')}
          </button>
        </>
      )}
    </Dropdown>
  );
}

const DRAFTS = 'void.drafts';
const MAX_DRAFTS = 50;

/** Unsent text per task, kept across restarts. */
function loadDrafts(): Record<string, string> {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFTS) ?? '{}') as unknown;
    return all && typeof all === 'object' ? (all as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveDraft(key: string, text: string): void {
  const all = loadDrafts();
  if ((all[key] ?? '') === text) return;
  delete all[key];
  if (text.trim()) all[key] = text.slice(0, 50_000);
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DRAFTS))) delete all[k];
  try {
    localStorage.setItem(DRAFTS, JSON.stringify(all));
  } catch {
    /* storage full: drafts stay for this session only */
  }
}
