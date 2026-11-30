import { useEffect, useState } from 'react';
import { CalendarClock, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { call, errorText, onSidecarEvent } from '../../api';
import type { AgentMode, ListedProfile, Profile, Project, PromptInfo, RecentProject, Schedule, ScheduleStatus, Settings } from '../../types';
import { listProfiles } from '../../profiles';
import { MODE_LABEL } from '../../timeline';
import { ProfileOptions } from './PromptSection';
import { locale, t } from '../../i18n';

type Save = (p: Partial<Settings>) => Promise<void>;
type Toast = (tone: 'info' | 'warn' | 'error', text: string) => void;

const MODES: AgentMode[] = ['auto', 'auto-edit', 'ask', 'plan'];
/** Weekday names in the interface language, Sunday first (Jan 4 2026 was a Sunday). */
const weekday = (d: number) => new Date(2026, 0, 4 + d).toLocaleDateString(locale(), { weekday: 'short' });
const when = (ms: number) => new Date(ms).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function describe(s: Schedule): string {
  if (s.kind === 'every') return t('Every {n} hours', { n: s.everyHours });
  if (s.days.length === 0 || s.days.length === 7) return t('Daily at {time}', { time: s.time });
  return t('{days} at {time}', { days: [...s.days].sort().map(weekday).join(', '), time: s.time });
}

const newId = (taken: string[]) => {
  let id = '';
  do id = `s-${Math.random().toString(36).slice(2, 10)}`;
  while (taken.includes(id));
  return id;
};

/** Tasks Workshop starts by itself while it runs (desktop only). */
export function ScheduleSection({ settings, save, project, toast }: { settings: Settings; save: Save; project: Project | null; toast: Toast }) {
  const list = settings.schedules;
  const [draft, setDraft] = useState<{ was: string | null; s: Schedule } | null>(null);
  const [status, setStatus] = useState<Record<string, ScheduleStatus>>({});
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [profiles, setProfiles] = useState<{ list: ListedProfile[]; builtins: Profile[] } | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const refresh = () => call<Record<string, ScheduleStatus>>('schedule.status', {}).then(setStatus, () => undefined);
  useEffect(() => {
    void refresh();
    call<RecentProject[]>('project.recent', {}).then(setRecent, () => undefined);
    call<PromptInfo>('prompt.info', {}).then(
      (info) => setProfiles({ list: listProfiles(info.builtins, settings.profiles, settings.hiddenProfiles), builtins: info.builtins }),
      () => undefined,
    );
    const off = onSidecarEvent((e) => {
      if (e.event === 'schedules.changed') setStatus(e.payload as Record<string, ScheduleStatus>);
    });
    return () => void off.then((f) => f());
  }, []);
  useEffect(() => void refresh(), [list]);

  const folders = [...new Set([...(project ? [project.root] : []), ...recent.map((r) => r.path)])];
  const blank = (): Schedule => ({
    id: newId(list.map((s) => s.id)),
    name: '',
    enabled: true,
    root: project?.root ?? folders[0] ?? '',
    prompt: '',
    profile: '',
    mode: 'auto',
    kind: 'at',
    everyHours: 24,
    time: '09:00',
    days: [1, 2, 3, 4, 5],
  });
  const store = async () => {
    if (!draft) return;
    const s = { ...draft.s, name: draft.s.name.trim() || draft.s.prompt.trim().split('\n')[0]!.slice(0, 60) };
    try {
      await save({ schedules: draft.was === null ? [...list, s] : list.map((x) => (x.id === draft.was ? s : x)) });
      setDraft(null);
    } catch {
      // save() already showed what was wrong.
    }
  };
  const runNow = async (s: Schedule) => {
    setRunning(s.id);
    try {
      await call('schedule.runNow', { id: s.id });
      toast('info', t('Started “{name}”.', { name: s.name }));
    } catch (err) {
      toast('error', errorText(err));
    } finally {
      setRunning(null);
      void refresh();
    }
  };
  const set = (patch: Partial<Schedule>) => draft && setDraft({ ...draft, s: { ...draft.s, ...patch } });
  const d = draft?.s;

  return (
    <>
      <h4>{t('Scheduled tasks')}</h4>
      <p>
        {t(
          'Workshop starts these tasks by itself while it is running (keep it in the tray to run them with the window closed). A run missed while Workshop was closed happens once when it starts, if it is less than 6 hours late.',
        )}
      </p>
      <div className="row">
        <button className="btn" disabled={list.length >= 50} onClick={() => setDraft({ was: null, s: blank() })}>
          <Plus size={14} /> {t('Add schedule')}
        </button>
      </div>
      {draft && d && (
        <div className="profile-editor">
          <label className="field">
            {t('Name')}
            <input className="input" maxLength={80} placeholder={t('Nightly tests')} value={d.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="field">
            {t('Project')}
            <select className="select mono" value={d.root} onChange={(e) => set({ root: e.target.value })}>
              {!folders.includes(d.root) && d.root && <option value={d.root}>{d.root}</option>}
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Task')}
            <textarea
              className="textarea"
              rows={4}
              maxLength={20_000}
              placeholder={t('Run the tests and fix what fails; summarize what changed.')}
              value={d.prompt}
              onChange={(e) => set({ prompt: e.target.value })}
            />
          </label>
          <div className="row">
            <label className="field grow">
              {t('Mode')}
              <select className="select" value={d.mode} onChange={(e) => set({ mode: e.target.value as AgentMode })}>
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(MODE_LABEL[m])}
                  </option>
                ))}
              </select>
            </label>
            <label className="field grow">
              {t('Profile')}
              <select className="select" value={d.profile} onChange={(e) => set({ profile: e.target.value })}>
                <option value="">{t('The project’s default')}</option>
                {profiles && <ProfileOptions profiles={profiles.list} builtins={profiles.builtins} />}
              </select>
            </label>
          </div>
          <div className="row">
            <label className="field">
              {t('Repeat')}
              <select className="select" value={d.kind} onChange={(e) => set({ kind: e.target.value as Schedule['kind'] })}>
                <option value="at">{t('At a time of day')}</option>
                <option value="every">{t('Every few hours')}</option>
              </select>
            </label>
            {d.kind === 'every' ? (
              <label className="field">
                {t('Hours between runs')}
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={168}
                  value={d.everyHours}
                  onChange={(e) => set({ everyHours: Math.min(168, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
                />
              </label>
            ) : (
              <label className="field">
                {t('Time')}
                <input className="input" type="time" value={d.time} onChange={(e) => e.target.value && set({ time: e.target.value })} />
              </label>
            )}
          </div>
          {d.kind === 'at' && (
            <div className="row schedule-days">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label key={day} className="check">
                  <input
                    type="checkbox"
                    checked={d.days.includes(day)}
                    onChange={(e) => set({ days: e.target.checked ? [...d.days, day] : d.days.filter((x) => x !== day) })}
                  />
                  <span>{weekday(day)}</span>
                </label>
              ))}
              <span className="muted">{t('None ticked = every day')}</span>
            </div>
          )}
          <p className="muted">
            {t('A scheduled task runs with your safety settings: what would ask still waits for your approval, and the budget limits apply.')}
          </p>
          <div className="row">
            <button className="btn primary" disabled={!d.prompt.trim() || !d.root} onClick={() => void store()}>
              {t('Save')}
            </button>
            <button className="btn" onClick={() => setDraft(null)}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      )}
      {list.length === 0 && !draft && <p className="muted">{t('No scheduled tasks yet.')}</p>}
      {list.map((s) => {
        const st = status[s.id];
        return (
          <div key={s.id} className="profile-row mcp-row">
            <input
              type="checkbox"
              checked={s.enabled}
              title={t('Enabled')}
              aria-label={t('Enabled')}
              onChange={(e) => void save({ schedules: list.map((x) => (x.id === s.id ? { ...x, enabled: e.target.checked } : x)) })}
            />
            <div className="grow">
              <div className="profile-name">
                <CalendarClock size={13} /> {s.name}
                <span className="chip">{describe(s)}</span>
                <span className="chip">{t(MODE_LABEL[s.mode])}</span>
              </div>
              <div className="profile-text muted mono">{s.root}</div>
              <div className="profile-text muted">
                {st?.nextRun ? t('Next: {when}', { when: when(st.nextRun) }) : t('Off')}
                {st?.lastRun && st.lastTaskId ? ` · ${t('Last: {when}', { when: when(st.lastRun) })}` : ''}
              </div>
              {st?.lastError && <div className="mcp-probe error">{st.lastError}</div>}
            </div>
            <button className="btn small" disabled={running !== null} onClick={() => void runNow(s)} title={t('Start it now')}>
              <Play size={13} /> {t('Run now')}
            </button>
            <button className="btn small ghost" title={t('Edit')} aria-label={t('Edit')} onClick={() => setDraft({ was: s.id, s })}>
              <Pencil size={13} />
            </button>
            <button
              className="btn small ghost"
              title={t('Delete')}
              aria-label={t('Delete')}
              onClick={() => {
                if (window.confirm(t('Delete the schedule “{name}”?', { name: s.name }))) void save({ schedules: list.filter((x) => x.id !== s.id) });
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        );
      })}
    </>
  );
}
