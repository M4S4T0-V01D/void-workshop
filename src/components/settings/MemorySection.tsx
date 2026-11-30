import { useEffect, useRef, useState } from 'react';
import { Crosshair, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { call, errorText } from '../../api';
import type { WindowMethod } from '../../rpcMethods';
import type { Project } from '../../types';
import { t } from '../../i18n';

type Toast = (tone: 'info' | 'warn' | 'error', text: string) => void;

interface Fact {
  id: number;
  project: string | null;
  date: string | null;
  category: string;
  detail: string;
}

interface MemoryView {
  file: string;
  text: string;
  mtimeMs: number;
  tooBig: boolean;
  db: {
    path: string;
    project: { name: string; status: string; summary: string; last_touched: string | null } | null;
    facts: Fact[];
    categories: string[];
  } | null;
}

/** MEMORY.txt and memory.db as the agent sees them for this project, to read and correct by hand. */
export function MemorySection({ project, toast }: { project: Project | null; toast: Toast }) {
  const [view, setView] = useState<MemoryView | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);

  const load = () => {
    if (!project) return;
    call<MemoryView>('memory.get', { root: project.root }).then(
      (v) => {
        setView(v);
        setText(v.text);
        setMissing(null);
      },
      (err) => setMissing(errorText(err)),
    );
  };
  useEffect(load, [project?.root]);

  if (!project) return <p className="muted">{t('Open a project to see its memory.')}</p>;
  if (missing)
    return (
      <>
        <h4>{t('Project memory')}</h4>
        <p className="muted">{missing}</p>
        <p>{t('Agents keep notes in a MEMORY.txt in the project folder or a folder above it (and dated facts in memory.db beside it). Create one to start.')}</p>
      </>
    );
  if (!view) return <p className="muted">{t('Loading…')}</p>;

  const saveText = async () => {
    try {
      const r = await call<{ mtimeMs: number }>('memory.save', { root: project.root, text, mtimeMs: view.mtimeMs });
      setView({ ...view, text, mtimeMs: r.mtimeMs });
      toast('info', t('Memory saved.'));
    } catch (err) {
      toast('error', errorText(err));
    }
  };

  /** Select the first line that names this project, so the box scrolls to it. */
  const jump = () => {
    const el = area.current;
    const names = [view.db?.project?.name, project.name].filter(Boolean) as string[];
    const at = names.map((n) => text.indexOf(n)).find((i) => i >= 0);
    if (!el || at === undefined) return toast('warn', t('This project is not named in MEMORY.txt.'));
    el.focus();
    el.setSelectionRange(at, at);
    const line = text.slice(0, at).split('\n').length;
    el.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(el).lineHeight || '18'));
  };

  return (
    <>
      <h4>{t('Project memory')}</h4>
      <p>{t('What agents remember between tasks. Fix a wrong note here and the next task reads the right one.')}</p>
      {view.db && <DbPanel root={project.root} db={view.db} toast={toast} onChange={load} />}
      <h4>{'MEMORY.txt'}</h4>
      <div className="row">
        <span className="mono muted grow">{view.file}</span>
        <button className="btn small" onClick={jump} title={t('Jump to this project')}>
          <Crosshair size={13} /> {t('This project')}
        </button>
        <button className="btn small" onClick={load} title={t('Reload')}>
          <RefreshCw size={13} />
        </button>
      </div>
      <textarea
        ref={area}
        className="textarea mono memory-text"
        rows={22}
        spellCheck={false}
        readOnly={view.tooBig}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="row">
        {view.tooBig && <span className="muted">{t('Too big to edit here; open it in the editor.')}</span>}
        <button className="btn primary" disabled={view.tooBig || text === view.text} onClick={() => void saveText()}>
          {t('Save')}
        </button>
        <button className="btn" disabled={text === view.text} onClick={() => setText(view.text)}>
          {t('Undo changes')}
        </button>
      </div>
    </>
  );
}

function DbPanel({ root, db, toast, onChange }: { root: string; db: NonNullable<MemoryView['db']>; toast: Toast; onChange: () => void }) {
  const p = db.project;
  const [status, setStatus] = useState(p?.status ?? '');
  const [summary, setSummary] = useState(p?.summary ?? '');
  const [category, setCategory] = useState('decision');
  const [detail, setDetail] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    setStatus(p?.status ?? '');
    setSummary(p?.summary ?? '');
  }, [p?.status, p?.summary]);

  const run = async (method: WindowMethod, params: Record<string, unknown>, done?: () => void) => {
    try {
      await call(method, { root, ...params });
      done?.();
      onChange();
    } catch (err) {
      toast('error', errorText(err));
    }
  };
  const q = filter.trim().toLowerCase();
  const facts = q ? db.facts.filter((f) => `${f.category} ${f.detail} ${f.date ?? ''}`.toLowerCase().includes(q)) : db.facts;

  return (
    <>
      <h4>{'memory.db'}</h4>
      {p ? (
        <>
          <label className="field">
            {t('Status')}
            <input className="input" maxLength={200} value={status} onChange={(e) => setStatus(e.target.value)} />
          </label>
          <label className="field">
            {t('Summary')}
            <textarea className="textarea" rows={3} maxLength={4000} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <div className="row">
            <span className="muted grow">{p.last_touched ? t('Last touched {date}', { date: p.last_touched }) : ''}</span>
            <button
              className="btn"
              disabled={!status.trim() || !summary.trim() || (status === p.status && summary === p.summary)}
              onClick={() => void run('memory.updateProject', { status, summary })}
            >
              {t('Save')}
            </button>
          </div>
        </>
      ) : (
        <p className="muted">{t('memory.db has no row for this project; showing the newest facts of all projects.')}</p>
      )}
      <div className="row">
        <input className="input memory-cat" list="memory-cats" maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} />
        <datalist id="memory-cats">
          {db.categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <input className="input grow" maxLength={4000} placeholder={t('A fact worth remembering')} value={detail} onChange={(e) => setDetail(e.target.value)} />
        <button
          className="btn"
          disabled={!category.trim() || !detail.trim()}
          onClick={() => void run('memory.addFact', { category, detail }, () => setDetail(''))}
        >
          <Plus size={14} /> {t('Add')}
        </button>
      </div>
      {db.facts.length > 8 && <input className="input" placeholder={t('Search facts')} value={filter} onChange={(e) => setFilter(e.target.value)} />}
      <div className="memory-facts">
        {facts.length === 0 && <p className="muted">{t('No facts yet.')}</p>}
        {facts.map((f) => (
          <div key={f.id} className="profile-row">
            <div className="grow">
              <div className="profile-name">
                <span className="chip">{f.category}</span>
                {f.date && <span className="muted">{f.date}</span>}
                {!p && f.project && <span className="chip cyan">{f.project}</span>}
              </div>
              <div className="memory-fact">{f.detail}</div>
            </div>
            <button className="btn small ghost" title={t('Delete')} aria-label={t('Delete')} onClick={() => void run('memory.deleteFact', { id: f.id })}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
