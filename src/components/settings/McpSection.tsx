import { useState } from 'react';
import { Pencil, Plug, Plus, Trash2 } from 'lucide-react';
import { call, errorText } from '../../api';
import type { McpServer, Project, Settings } from '../../types';
import { Callout } from '../common';
import { t } from '../../i18n';

type Save = (p: Partial<Settings>) => Promise<void>;

interface Probe {
  ok: boolean;
  server?: string;
  tools: Array<{ name: string; description: string }>;
  error?: string;
}

const BLANK: McpServer = { name: '', enabled: true, type: 'stdio', command: '', args: [], env: {}, url: '', headers: {}, projects: [], autoApprove: false };

/** "KEY=value" (env) or "Name: value" (headers) lines to a record, and back. */
export function parsePairs(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const at = line.indexOf(sep);
    if (at <= 0) continue;
    out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}
const pairs = (r: Record<string, string>, sep: string) =>
  Object.entries(r)
    .map(([k, v]) => `${k}${sep}${v}`)
    .join('\n');

/** A server name the runtime accepts: lowercase slug, unique. */
export function serverName(raw: string, taken: string[]): string {
  const base =
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^[-_]+|-+$/g, '')
      .slice(0, 28) || 'server';
  let name = base === 'workshop' ? 'workshop-2' : base;
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}`;
  return name;
}

interface Draft {
  was: string | null;
  server: McpServer;
  args: string;
  env: string;
  headers: string;
  projects: string;
}

const toDraft = (s: McpServer, was: string | null): Draft => ({
  was,
  server: s,
  args: s.args.join('\n'),
  env: pairs(s.env, '='),
  headers: pairs(s.headers, ': '),
  projects: s.projects.join('\n'),
});

function fromDraft(d: Draft, taken: string[]): McpServer {
  const lines = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  const stdio = d.server.type === 'stdio';
  return {
    ...d.server,
    name: serverName(d.server.name || d.server.command.split('/').pop() || d.server.url.replace(/^https?:\/\//, '').split(/[./]/)[0] || '', taken),
    command: stdio ? d.server.command.trim() : '',
    args: stdio ? lines(d.args) : [],
    env: stdio ? parsePairs(d.env, '=') : {},
    url: stdio ? '' : d.server.url.trim(),
    headers: stdio ? {} : parsePairs(d.headers, ':'),
    projects: lines(d.projects),
  };
}

/** The user's MCP servers: what tools agents may use beyond Workshop's own. */
export function McpSection({ settings, save, project }: { settings: Settings; save: Save; project: Project | null }) {
  const list = settings.mcpServers;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [probes, setProbes] = useState<Record<string, Probe | 'busy'>>({});

  const store = async () => {
    if (!draft) return;
    const next = fromDraft(
      draft,
      list.filter((s) => s.name !== draft.was).map((s) => s.name),
    );
    try {
      await save({ mcpServers: draft.was === null ? [...list, next] : list.map((s) => (s.name === draft.was ? next : s)) });
      setDraft(null);
    } catch {
      // save() already showed what was wrong.
    }
  };
  const update = (name: string, patch: Partial<McpServer>) => void save({ mcpServers: list.map((s) => (s.name === name ? { ...s, ...patch } : s)) });
  const test = async (s: McpServer) => {
    setProbes((p) => ({ ...p, [s.name]: 'busy' }));
    try {
      const r = await call<Probe>('mcp.test', { server: s, ...(project ? { root: project.root } : {}) });
      setProbes((p) => ({ ...p, [s.name]: r }));
    } catch (err) {
      setProbes((p) => ({ ...p, [s.name]: { ok: false, tools: [], error: errorText(err) } }));
    }
  };
  const valid = (d: Draft) => (d.server.type === 'stdio' ? !!d.server.command.trim() : /^https?:\/\/\S+$/.test(d.server.url.trim()));

  return (
    <>
      <h4>{t('MCP servers')}</h4>
      <p>{t('Give agents more tools: databases, issue trackers, browsers, docs. Each server adds its tools to new tasks; every tool call asks you first.')}</p>
      <Callout tone="warn">
        {t('A command server runs as your own program, outside the command sandbox, with the environment you give it. Add only servers you trust.')}
      </Callout>
      <div className="row">
        <button className="btn" disabled={list.length >= 30} onClick={() => setDraft(toDraft(BLANK, null))}>
          <Plus size={14} /> {t('Add server')}
        </button>
      </div>
      {draft && (
        <div className="profile-editor">
          <div className="row">
            <label className="field grow">
              {t('Name')}
              <input
                className="input mono"
                maxLength={32}
                placeholder="github"
                value={draft.server.name}
                onChange={(e) => setDraft({ ...draft, server: { ...draft.server, name: e.target.value } })}
              />
            </label>
            <label className="field">
              {t('Kind')}
              <select
                className="select"
                value={draft.server.type}
                onChange={(e) => setDraft({ ...draft, server: { ...draft.server, type: e.target.value as McpServer['type'] } })}
              >
                <option value="stdio">{t('Command (stdio)')}</option>
                <option value="http">{t('URL (HTTP)')}</option>
                <option value="sse">{t('URL (SSE)')}</option>
              </select>
            </label>
          </div>
          {draft.server.type === 'stdio' ? (
            <>
              <label className="field">
                {t('Command')}
                <input
                  className="input mono"
                  maxLength={500}
                  placeholder="npx"
                  value={draft.server.command}
                  onChange={(e) => setDraft({ ...draft, server: { ...draft.server, command: e.target.value } })}
                />
              </label>
              <label className="field">
                {t('Arguments (one per line)')}
                <textarea
                  className="textarea mono"
                  rows={3}
                  placeholder={'-y\n@modelcontextprotocol/server-github'}
                  value={draft.args}
                  onChange={(e) => setDraft({ ...draft, args: e.target.value })}
                />
              </label>
              <label className="field">
                {t('Environment (KEY=value per line)')}
                <textarea
                  className="textarea mono"
                  rows={2}
                  spellCheck={false}
                  placeholder="GITHUB_PERSONAL_ACCESS_TOKEN=…"
                  value={draft.env}
                  onChange={(e) => setDraft({ ...draft, env: e.target.value })}
                />
              </label>
            </>
          ) : (
            <>
              <label className="field">
                {t('URL')}
                <input
                  className="input mono"
                  maxLength={1000}
                  placeholder="https://example.com/mcp"
                  value={draft.server.url}
                  onChange={(e) => setDraft({ ...draft, server: { ...draft.server, url: e.target.value } })}
                />
              </label>
              <label className="field">
                {t('Headers (Name: value per line)')}
                <textarea
                  className="textarea mono"
                  rows={2}
                  spellCheck={false}
                  placeholder="Authorization: Bearer …"
                  value={draft.headers}
                  onChange={(e) => setDraft({ ...draft, headers: e.target.value })}
                />
              </label>
            </>
          )}
          <label className="field">
            {t('Only in these project folders (one per line; empty = every project)')}
            <textarea className="textarea mono" rows={2} value={draft.projects} onChange={(e) => setDraft({ ...draft, projects: e.target.value })} />
          </label>
          {project && (
            <div className="row">
              <button className="btn small" onClick={() => setDraft({ ...draft, projects: project.root })}>
                {t('Only this project')}
              </button>
            </div>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={draft.server.autoApprove}
              onChange={(e) => setDraft({ ...draft, server: { ...draft.server, autoApprove: e.target.checked } })}
            />
            <span>{t('In Auto, run its tools without asking')}</span>
          </label>
          <div className="row">
            <button className="btn primary" disabled={!valid(draft)} onClick={() => void store()}>
              {t('Save')}
            </button>
            <button className="btn" onClick={() => setDraft(null)}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      )}
      {list.length === 0 && !draft && <p className="muted">{t('No MCP servers yet.')}</p>}
      {list.map((s) => {
        const probe = probes[s.name];
        return (
          <div key={s.name} className="profile-row mcp-row">
            <input
              type="checkbox"
              checked={s.enabled}
              title={t('Enabled')}
              aria-label={t('Enabled')}
              onChange={(e) => update(s.name, { enabled: e.target.checked })}
            />
            <div className="grow">
              <div className="profile-name">
                <span className="mono">{s.name}</span>
                <span className="chip">{s.type}</span>
                {s.autoApprove && <span className="chip cyan">{t('auto in Auto')}</span>}
                {s.projects.length > 0 && <span className="chip">{t('{n} folders', { n: s.projects.length })}</span>}
              </div>
              <div className="profile-text muted mono">{s.type === 'stdio' ? [s.command, ...s.args].join(' ') : s.url}</div>
              {probe === 'busy' && <div className="muted">{t('Connecting…')}</div>}
              {probe && probe !== 'busy' && (
                <div className={probe.ok ? 'mcp-probe' : 'mcp-probe error'}>
                  {probe.ok
                    ? `${probe.server ? `${probe.server}: ` : ''}${t('{n} tools', { n: probe.tools.length })} — ${probe.tools.map((x) => x.name).join(', ')}`
                    : probe.error}
                </div>
              )}
            </div>
            <button className="btn small" disabled={probe === 'busy'} onClick={() => void test(s)} title={t('Connect and list its tools')}>
              <Plug size={13} /> {t('Test')}
            </button>
            <button className="btn small ghost" title={t('Edit')} aria-label={t('Edit')} onClick={() => setDraft(toDraft(s, s.name))}>
              <Pencil size={13} />
            </button>
            <button
              className="btn small ghost"
              title={t('Delete')}
              aria-label={t('Delete')}
              onClick={() => {
                if (window.confirm(t('Remove the MCP server {name}?', { name: s.name }))) void save({ mcpServers: list.filter((x) => x.name !== s.name) });
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        );
      })}
      <p className="muted">{t('Changes apply to tasks started after saving.')}</p>
    </>
  );
}
