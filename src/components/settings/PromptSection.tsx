import { useEffect, useMemo, useState } from 'react';
import { Copy, Eye, EyeOff, Lock, Pencil, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { call, errorText } from '../../api';
import type { ListedProfile, ModelEntry, Profile, ProfileGroup, Project, ProjectPrompt, PromptInfo, PromptSection as Section, SavedPrompt, Settings } from '../../types';
import { GROUP_LABEL, PROFILE_GROUPS, listProfiles, profileId, profileName } from '../../profiles';
import { msg, t } from '../../i18n';

type Save = (p: Partial<Settings>) => Promise<void>;
type Toast = (tone: 'info' | 'warn' | 'error', text: string) => void;

const SECTION_LABEL: Record<Section, string> = { workflow: msg('Workflow'), efficiency: msg('Efficiency') };

/** Options for a profile <select>, grouped like the list. */
export function ProfileOptions({ profiles, builtins }: { profiles: ListedProfile[]; builtins?: Profile[] }) {
  return (
    <>
      {PROFILE_GROUPS.map((g) => {
        const of = profiles.filter((p) => p.group === g);
        return of.length ? (
          <optgroup key={g} label={t(GROUP_LABEL[g])}>
            {of.map((p) => (
              <option key={p.id} value={p.id}>
                {profileName(p, builtins)}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
    </>
  );
}

export function PromptSettings({
  settings,
  save,
  project,
  models,
  toast,
}: {
  settings: Settings;
  save: Save;
  project: Project | null;
  models: ModelEntry[];
  toast: Toast;
}) {
  const [info, setInfo] = useState<PromptInfo | null>(null);
  // The locked authorship rule names the author, so it reloads when that changes.
  useEffect(() => {
    call<PromptInfo>('prompt.info', {}).then(setInfo, (err) => toast('error', errorText(err)));
  }, [settings.authorName, settings.authorEmail]);
  if (!info) return <p className="muted">{t('Loading…')}</p>;
  const profiles = listProfiles(info.builtins, settings.profiles, settings.hiddenProfiles);
  return (
    <>
      <Author settings={settings} save={save} />
      <GlobalInstructions settings={settings} save={save} />
      {project && <ProjectInstructions project={project} profiles={profiles} builtins={info.builtins} toast={toast} />}
      <Profiles info={info} profiles={profiles} settings={settings} save={save} models={models} />
      <SavedPrompts settings={settings} save={save} />
      <BuiltinRules info={info} settings={settings} save={save} />
      <Preview project={project} profiles={profiles} builtins={info.builtins} settings={settings} toast={toast} />
    </>
  );
}

function Author({ settings, save }: { settings: Settings; save: Save }) {
  const [name, setName] = useState(settings.authorName);
  const [email, setEmail] = useState(settings.authorEmail);
  const badEmail = !!email.trim() && !/^[^\s<>"@]+@[^\s<>"@]+$/.test(email.trim());
  const changed = name.trim() !== settings.authorName || email.trim() !== settings.authorEmail;
  return (
    <>
      <h4>{t('Author')}</h4>
      <p className="muted">
        {t('Everything the agent makes is signed with this name: commits (as git author and committer), pull requests, release notes and docs. It never signs anything as Claude or any other AI. Leave it empty to use your git identity.')}
      </p>
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          {t('Name')}
          <input className="input" maxLength={100} value={name} placeholder={t('e.g. Ada Lovelace')} onChange={(e) => setName(e.target.value.replace(/[\r\n<>"]/g, ''))} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          {t('Email (optional)')}
          <input className="input" maxLength={200} type="email" value={email} placeholder="ada@example.com" onChange={(e) => setEmail(e.target.value)} />
        </label>
      </div>
      {badEmail && <p className="muted">{t('Not an email address')}</p>}
      <div className="row">
        <button
          className="btn primary"
          disabled={!changed || badEmail || (!name.trim() && !!email.trim())}
          onClick={() => void save({ authorName: name.trim(), authorEmail: name.trim() ? email.trim() : '' })}
        >
          {t('Save')}
        </button>
      </div>
    </>
  );
}

function GlobalInstructions({ settings, save }: { settings: Settings; save: Save }) {
  const [draft, setDraft] = useState(settings.customInstructions);
  return (
    <>
      <h4>{t('Your instructions')}</h4>
      <label className="field">
        {t('Added to the system prompt of every task, in every project. Applies to new sessions.')}
        <textarea
          className="textarea mono"
          rows={6}
          maxLength={20_000}
          placeholder={t('e.g. "Use British English in comments. Prefer pnpm. Never touch the deploy folder."')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <div className="row">
        <button className="btn primary" disabled={draft === settings.customInstructions} onClick={() => void save({ customInstructions: draft })}>
          {t('Save')}
        </button>
      </div>
    </>
  );
}

function ProjectInstructions({ project, profiles, builtins, toast }: { project: Project; profiles: ListedProfile[]; builtins: Profile[]; toast: Toast }) {
  const [saved, setSaved] = useState<ProjectPrompt | null>(null);
  const [draft, setDraft] = useState<ProjectPrompt>({ instructions: '', profile: '' });
  useEffect(() => {
    call<ProjectPrompt>('project.prompt', { root: project.root }).then(
      (p) => {
        setSaved(p);
        setDraft(p);
      },
      (err) => toast('error', errorText(err)),
    );
  }, [project.root]);
  const store = async () => {
    try {
      const p = await call<ProjectPrompt>('project.setPrompt', { root: project.root, ...draft });
      setSaved(p);
      setDraft(p);
      toast('info', t('Project instructions saved. Applies to new tasks.'));
    } catch (err) {
      toast('error', errorText(err));
    }
  };
  if (!saved) return null;
  return (
    <>
      <h4>{t('Instructions for {name}', { name: project.name })}</h4>
      <label className="field">
        {t('Profile for new tasks in this project')}
        <select className="select" value={draft.profile} onChange={(e) => setDraft({ ...draft, profile: e.target.value })}>
          <option value="">{t('The default profile')}</option>
          <ProfileOptions profiles={profiles} builtins={builtins} />
        </select>
      </label>
      <label className="field">
        {t('Added after your own instructions, only in this project.')}
        <textarea
          className="textarea mono"
          rows={5}
          maxLength={20_000}
          placeholder={t('e.g. "This is a Kotlin app; build with ./gradlew assembleDebug."')}
          value={draft.instructions}
          onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
        />
      </label>
      <div className="row">
        <button
          className="btn primary"
          disabled={draft.instructions === saved.instructions && draft.profile === saved.profile}
          onClick={() => void store()}
        >
          {t('Save')}
        </button>
      </div>
    </>
  );
}

interface Draft {
  /** The id being edited; null for a new profile. */
  id: string | null;
  profile: Profile;
}

function Profiles({ info, profiles, settings, save, models }: { info: PromptInfo; profiles: ListedProfile[]; settings: Settings; save: Save; models: ModelEntry[] }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [filter, setFilter] = useState('');
  const taken = useMemo(() => new Set([...info.builtins.map((b) => b.id), ...settings.profiles.map((p) => p.id)]), [info, settings.profiles]);
  const hidden = info.builtins.filter((b) => settings.hiddenProfiles.includes(b.id));
  const q = filter.trim().toLowerCase();
  const shown = q
    ? profiles.filter((p) => `${profileName(p, info.builtins)} ${p.name} ${p.instructions}`.toLowerCase().includes(q))
    : profiles;

  const own = (fn: (list: Profile[]) => Profile[]) => save({ profiles: fn(settings.profiles) });
  const store = async (d: Draft) => {
    const p = { ...d.profile, name: d.profile.name.trim() };
    if (!p.name) return;
    const id = d.id ?? profileId(p.name, taken);
    await own((list) => {
      const next = { ...p, id };
      return list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? next : x)) : [...list, next];
    });
    setDraft(null);
  };

  return (
    <>
      <h4>{t('Agent profiles')}</h4>
      <p>
        {t(
          'A profile adds instructions for how the agent works: a reviewer, a careful engineer, an Android developer… Pick one per task under the prompt box, per project above, or a default here. Profiles only add instructions; approvals, the sandbox and blocks stay the same.',
        )}
      </p>
      <label className="field">
        {t('Default profile')}
        <select className="select" value={settings.defaultProfile} onChange={(e) => void save({ defaultProfile: e.target.value })}>
          <option value="">{t('None')}</option>
          <ProfileOptions profiles={profiles} builtins={info.builtins} />
        </select>
      </label>
      <div className="row">
        <input className="input" placeholder={t('Search profiles')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button
          className="btn"
          onClick={() => setDraft({ id: null, profile: { id: '', name: '', group: 'work', instructions: '', model: null } })}
          disabled={settings.profiles.length >= 300}
        >
          <Plus size={14} /> {t('New profile')}
        </button>
      </div>
      {draft && <ProfileEditor draft={draft} models={models} onChange={setDraft} onSave={() => void store(draft)} onCancel={() => setDraft(null)} />}
      {PROFILE_GROUPS.map((g) => {
        const of = shown.filter((p) => p.group === g);
        if (!of.length) return null;
        return (
          <div key={g} className="profile-group">
            <div className="profile-group-title">{t(GROUP_LABEL[g])}</div>
            {of.map((p) => (
              <div key={p.id} className="profile-row">
                <div className="grow">
                  <div className="profile-name">
                    {profileName(p, info.builtins)}
                    {p.id === settings.defaultProfile && <span className="chip accent">{t('Default')}</span>}
                    {p.edited && <span className="chip warn">{t('Edited')}</span>}
                    {!p.builtin && <span className="chip cyan">{t('Yours')}</span>}
                    {p.model && <span className="chip mono">{p.model}</span>}
                  </div>
                  <div className="profile-text muted">{p.instructions.split('\n')[0]?.replace(/^- /, '')}</div>
                </div>
                <button className="btn small ghost" title={t('Edit')} aria-label={t('Edit')} onClick={() => setDraft({ id: p.id, profile: strip(p) })}>
                  <Pencil size={13} />
                </button>
                <button
                  className="btn small ghost"
                  title={t('Duplicate')}
                  aria-label={t('Duplicate')}
                  onClick={() => setDraft({ id: null, profile: { ...strip(p), name: t('{name} (copy)', { name: profileName(p, info.builtins) }) } })}
                >
                  <Copy size={13} />
                </button>
                {p.edited && (
                  <button
                    className="btn small ghost"
                    title={t('Reset to default')}
                    aria-label={t('Reset to default')}
                    onClick={() => void own((list) => list.filter((x) => x.id !== p.id))}
                  >
                    <RotateCcw size={13} />
                  </button>
                )}
                {p.builtin ? (
                  <button
                    className="btn small ghost"
                    title={t('Hide')}
                    aria-label={t('Hide')}
                    onClick={() => void save({ hiddenProfiles: [...settings.hiddenProfiles, p.id] })}
                  >
                    <EyeOff size={13} />
                  </button>
                ) : (
                  <button className="btn small ghost" title={t('Delete')} aria-label={t('Delete')} onClick={() => void own((list) => list.filter((x) => x.id !== p.id))}>
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        );
      })}
      {hidden.length > 0 && (
        <div className="profile-group">
          <div className="profile-group-title">{t('Hidden')}</div>
          {hidden.map((b) => (
            <div key={b.id} className="profile-row">
              <div className="grow muted">{profileName(b)}</div>
              <button
                className="btn small ghost"
                title={t('Show')}
                aria-label={t('Show')}
                onClick={() => void save({ hiddenProfiles: settings.hiddenProfiles.filter((x) => x !== b.id) })}
              >
                <Eye size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const strip = (p: ListedProfile): Profile => ({ id: p.id, name: p.name, group: p.group, instructions: p.instructions, model: p.model });

function ProfileEditor({
  draft,
  models,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft;
  models: ModelEntry[];
  onChange: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const p = draft.profile;
  const set = (patch: Partial<Profile>) => onChange({ ...draft, profile: { ...p, ...patch } });
  return (
    <div className="profile-editor">
      <div className="grid2">
        <label className="field" style={{ flex: 1 }}>
          {t('Name')}
          <input className="input" maxLength={80} value={p.name} autoFocus onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="field">
          {t('Group')}
          <select className="select" value={p.group} onChange={(e) => set({ group: e.target.value as ProfileGroup })}>
            {PROFILE_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(GROUP_LABEL[g])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        {t('Model for tasks with this profile')}
        <select className="select" value={p.model ?? ''} onChange={(e) => set({ model: e.target.value || null })}>
          <option value="">{t('The usual model')}</option>
          {p.model && !models.some((m) => m.id === p.model) && <option value={p.model}>{p.model}</option>}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {t('Instructions (sent to the model as written)')}
        <textarea className="textarea mono" rows={8} maxLength={20_000} value={p.instructions} onChange={(e) => set({ instructions: e.target.value })} />
      </label>
      <div className="row">
        <button className="btn primary" disabled={!p.name.trim()} onClick={onSave}>
          {t('Save profile')}
        </button>
        <button className="btn ghost" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </div>
  );
}

function BuiltinRules({ info, settings, save }: { info: PromptInfo; settings: Settings; save: Save }) {
  return (
    <>
      <h4>{t("Workshop's built-in rules")}</h4>
      <p>{t('You can rewrite the workflow and efficiency rules. The security and authorship rules are locked: they keep your keys and history safe whatever else the prompt says.')}</p>
      {(['workflow', 'efficiency'] as const).map((k) => (
        <SectionEditor
          key={k}
          label={t(SECTION_LABEL[k])}
          value={settings.promptOverrides[k] ?? info.defaults[k]}
          changed={settings.promptOverrides[k] !== null}
          onSave={(text) => void save({ promptOverrides: { ...settings.promptOverrides, [k]: text.trim() === info.defaults[k].trim() ? null : text } })}
          onReset={() => void save({ promptOverrides: { ...settings.promptOverrides, [k]: null } })}
        />
      ))}
      {(
        [
          [msg('Security (locked)'), info.locked.security],
          [msg('Authorship (locked)'), info.locked.authorship],
        ] as const
      ).map(([label, text]) => (
        <div key={label} className="field">
          <span>
            <Lock size={12} /> {t(label)}
          </span>
          <pre className="prompt-text locked">{text}</pre>
        </div>
      ))}
    </>
  );
}

function SectionEditor({ label, value, changed, onSave, onReset }: { label: string; value: string; changed: boolean; onSave: (t: string) => void; onReset: () => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="field">
      <span>
        {label} {changed && <span className="chip warn">{t('Edited')}</span>}
      </span>
      <textarea className="textarea mono" rows={7} maxLength={20_000} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <div className="row">
        <button className="btn primary" disabled={draft === value || !draft.trim()} onClick={() => onSave(draft)}>
          {t('Save')}
        </button>
        <button className="btn ghost" disabled={!changed} onClick={onReset}>
          <RotateCcw size={13} /> {t('Reset to default')}
        </button>
      </div>
    </div>
  );
}

function Preview({
  project,
  profiles,
  builtins,
  settings,
  toast,
}: {
  project: Project | null;
  profiles: ListedProfile[];
  builtins: Profile[];
  settings: Settings;
  toast: Toast;
}) {
  /** undefined: what a new task in this project gets. */
  const [profile, setProfile] = useState<string | undefined>(undefined);
  const [text, setText] = useState<string | null>(null);
  const load = () => {
    if (!project) return;
    call<{ text: string; profile: string | null }>('prompt.preview', { root: project.root, ...(profile !== undefined ? { profile } : {}) }).then(
      (r) => setText(r.text),
      (err) => toast('error', errorText(err)),
    );
  };
  useEffect(load, [project?.root, profile, settings]);
  return (
    <>
      <h4>{t('Preview')}</h4>
      {!project ? (
        <p>{t('Open a project to preview the full prompt its tasks get.')}</p>
      ) : (
        <>
          <p>{t("What Workshop adds to the agent's system prompt for a new task in this project (after Claude Code's own prompt).")}</p>
          <div className="row">
            <select className="select" value={profile ?? '*'} onChange={(e) => setProfile(e.target.value === '*' ? undefined : e.target.value)}>
              <option value="*">{t("This project's profile")}</option>
              <option value="">{t('No profile')}</option>
              <ProfileOptions profiles={profiles} builtins={builtins} />
            </select>
            <button className="btn" title={t('Refresh')} aria-label={t('Refresh')} onClick={load}>
              <RefreshCw size={14} />
            </button>
          </div>
          {text !== null && <pre className="prompt-text">{text}</pre>}
        </>
      )}
    </>
  );
}

/** A name for a saved prompt: lowercase words joined by dashes, unique among the others. */
export function promptName(raw: string, taken: string[]): string {
  const base = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|-+$/g, '').slice(0, 36) || 'prompt';
  let name = base;
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}`;
  return name;
}

function SavedPrompts({ settings, save }: { settings: Settings; save: Save }) {
  const [draft, setDraft] = useState<{ was: string | null; prompt: SavedPrompt } | null>(null);
  const list = settings.savedPrompts;
  const store = async () => {
    if (!draft || !draft.prompt.text.trim()) return;
    const others = list.filter((p) => p.name !== draft.was).map((p) => p.name);
    const next = { name: promptName(draft.prompt.name, others), text: draft.prompt.text.trim() };
    await save({ savedPrompts: draft.was === null ? [...list, next] : list.map((p) => (p.name === draft.was ? next : p)) });
    setDraft(null);
  };
  return (
    <>
      <h4>{t('Saved prompts')}</h4>
      <p>{t('Prompts you use again and again. Type / in the prompt box to pick one; VOID Portal shows them as chips.')}</p>
      <div className="row">
        <button className="btn" disabled={list.length >= 100} onClick={() => setDraft({ was: null, prompt: { name: '', text: '' } })}>
          <Plus size={14} /> {t('New saved prompt')}
        </button>
      </div>
      {draft && (
        <div className="profile-editor">
          <label className="field">
            {t('Name (what you type after the /)')}
            <input
              className="input mono"
              maxLength={40}
              placeholder="review"
              value={draft.prompt.name}
              onChange={(e) => setDraft({ ...draft, prompt: { ...draft.prompt, name: e.target.value } })}
            />
          </label>
          <label className="field">
            {t('Text')}
            <textarea
              className="textarea"
              rows={4}
              maxLength={4000}
              value={draft.prompt.text}
              onChange={(e) => setDraft({ ...draft, prompt: { ...draft.prompt, text: e.target.value } })}
            />
          </label>
          <div className="row">
            <button className="btn primary" disabled={!draft.prompt.text.trim()} onClick={() => void store()}>
              {t('Save')}
            </button>
            <button className="btn" onClick={() => setDraft(null)}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      )}
      {list.map((p) => (
        <div key={p.name} className="profile-row">
          <div className="grow">
            <div className="profile-name mono">/{p.name}</div>
            <div className="profile-text muted">{p.text.split('\n')[0]}</div>
          </div>
          <button className="btn small ghost" title={t('Edit')} aria-label={t('Edit')} onClick={() => setDraft({ was: p.name, prompt: p })}>
            <Pencil size={13} />
          </button>
          <button
            className="btn small ghost"
            title={t('Delete')}
            aria-label={t('Delete')}
            onClick={() => void save({ savedPrompts: list.filter((x) => x.name !== p.name) })}
          >
            <Trash2 size={13} />
          </button>
        </div>
      ))}
    </>
  );
}
