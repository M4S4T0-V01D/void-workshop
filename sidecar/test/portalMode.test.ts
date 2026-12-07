import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortalClient, PortalError, portalConfigFromLink } from '../src/portalClient.js';
import { PortalMode, type PortalHost } from '../src/portalMode.js';
import { deriveKeys, open, pairingLink, seal } from '../src/remoteCrypto.js';
import type { SocketFactory, WebSocketLike } from '../src/remote.js';
import type { Settings } from '../src/settings.js';

const SECRET = Buffer.alloc(32, 7);
const LINK = pairingLink('wss://relay.example', SECRET, 'desk');
const tick = () => new Promise((r) => setTimeout(r, 0));

/** The relay plus the other PC: answers calls with `answer` and reports the PC online after the socket opens. */
class FakePc {
  keys = deriveKeys(SECRET);
  online = true;
  calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  urls: string[] = [];
  ws: WebSocketLike | null = null;
  answer: (method: string, params: Record<string, unknown>) => unknown = () => ({});
  factory: SocketFactory = (url) => {
    this.urls.push(url);
    const ws: WebSocketLike = {
      readyState: 0,
      send: (d: string) => {
        const frame = JSON.parse(d) as { t: string; d?: string };
        if (frame.t !== 'msg') return;
        const msg = open(this.keys, 'p2h', frame.d!) as { id: string; method: string; params: Record<string, unknown> };
        this.calls.push({ method: msg.method, params: msg.params });
        let reply: Record<string, unknown>;
        try {
          reply = { type: 'reply', id: msg.id, ok: true, result: this.answer(msg.method, msg.params) };
        } catch (err) {
          reply = { type: 'reply', id: msg.id, ok: false, error: { code: 'forbidden', message: (err as Error).message } };
        }
        queueMicrotask(() => this.deliver(reply));
      },
      close() {
        this.readyState = 3;
      },
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    this.ws = ws;
    queueMicrotask(() => {
      ws.readyState = 1;
      ws.onopen?.({});
      ws.onmessage?.({ data: JSON.stringify({ t: 'peer', role: 'host', online: this.online }) });
    });
    return ws;
  };
  deliver(payload: unknown, kept = false): void {
    this.ws?.onmessage?.({ data: JSON.stringify({ t: 'msg', d: seal(this.keys, 'h2p', payload), ...(kept ? { kept: true } : {}) }) });
  }
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup(pc = new FakePc()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'void-portal-'));
  dirs.push(dir);
  let local: Record<string, unknown> = { themeId: 'void', language: 'en', model: 'local-model', provider: 'anthropic' };
  const events: Array<[string, unknown]> = [];
  const modes: boolean[] = [];
  const host: PortalHost = {
    settings: () => local as unknown as Settings,
    updateLocalSettings: async (patch) => {
      local = { ...local, ...patch };
      return local as unknown as Settings;
    },
    localInit: async () => ({ version: 'x', settings: local }),
    emitToWindow: (e, p) => events.push([e, p]),
    modeChanged: (a) => modes.push(a),
  };
  const file = path.join(dir, 'portal.json');
  const mode = new PortalMode(file, host, pc.factory);
  return { pc, mode, events, modes, file, local: () => local };
}

describe('portal client', () => {
  it('reads a pairing link and rejects anything else', () => {
    const c = portalConfigFromLink(`  ${LINK} `);
    expect(c.relayUrl).toBe('wss://relay.example');
    expect(Buffer.from(c.secret, 'base64url').equals(SECRET)).toBe(true);
    expect(() => portalConfigFromLink('https://example.com')).toThrow(PortalError);
  });

  it('connects in the phone role and round-trips a call', async () => {
    const pc = new FakePc();
    pc.answer = (m, p) => ({ echo: m, p });
    const statuses: unknown[] = [];
    const client = new PortalClient(portalConfigFromLink(LINK), pc.factory, () => undefined, (s) => statuses.push(s));
    client.start();
    await tick();
    expect(pc.urls[0]).toBe(`wss://relay.example/v1/channel/${pc.keys.channelId}?role=phone`);
    expect(client.status()).toMatchObject({ connected: true, pcOnline: true });
    await expect(client.call('task.list', { root: '/r' })).resolves.toEqual({ echo: 'task.list', p: { root: '/r' } });
    pc.answer = () => {
      throw new Error('not available from the phone');
    };
    await expect(client.call('task.update')).rejects.toMatchObject({ code: 'forbidden', message: 'not available from the phone' });
    client.stop();
  });

  it('fails at once while the PC is offline and passes on its events, not kept notifications', async () => {
    const pc = new FakePc();
    pc.online = false;
    const events: string[] = [];
    const client = new PortalClient(portalConfigFromLink(LINK), pc.factory, (e) => events.push(e), () => undefined);
    client.start();
    await tick();
    await expect(client.call('task.list')).rejects.toMatchObject({ code: 'offline' });
    expect(pc.calls).toHaveLength(0);
    pc.deliver({ type: 'event', event: 'task.updated', payload: {} }, true);
    expect(events).toEqual([]);
    pc.deliver({ type: 'event', event: 'task.updated', payload: {} });
    expect(events).toEqual(['task.updated']);
    expect(client.pcOnline).toBe(true);
    client.stop();
  });

  it('fails pending calls when the PC leaves', async () => {
    vi.useFakeTimers();
    try {
      const pc = new FakePc();
      const client = new PortalClient(portalConfigFromLink(LINK), pc.factory, () => undefined, () => undefined);
      client.start();
      await vi.advanceTimersByTimeAsync(0);
      pc.answer = () => undefined;
      const send = pc.ws!.send;
      pc.ws!.send = () => undefined; // the PC never answers
      const call = client.call('task.get', { id: 't' });
      pc.ws!.onmessage?.({ data: JSON.stringify({ t: 'peer', role: 'host', online: false }) });
      await expect(call).rejects.toMatchObject({ code: 'offline' });
      pc.ws!.send = send;
      client.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('portal mode', () => {
  it('saves the connection, pauses this PC and forgets it on disconnect', async () => {
    const { mode, modes, file, events } = setup();
    await mode.connect(LINK);
    expect(mode.active).toBe(true);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(modes).toEqual([true]);
    await tick();
    expect(events.some(([e, p]) => e === 'portal.status' && (p as { pcOnline: boolean }).pcOnline)).toBe(true);
    mode.disconnect();
    expect(mode.active).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
    expect(modes).toEqual([true, false]);
    expect(events.at(-1)).toEqual(['portal.status', { active: false }]);
  });

  it('resumes a saved connection at start', async () => {
    const first = setup();
    await first.mode.connect(LINK);
    first.mode.stop();
    const again = new PortalMode(first.file, { ...({} as PortalHost), modeChanged: () => undefined, emitToWindow: () => undefined } as PortalHost, first.pc.factory);
    expect(again.resume()).toBe(true);
    expect(again.active).toBe(true);
    again.stop();
  });

  it('builds app.init from the PC state and keeps this PC theme and language', async () => {
    const { mode, pc } = setup();
    pc.answer = (m) => {
      if (m === 'remote.state')
        return {
          pc: 'big-desk',
          version: '0.4.0',
          settings: { model: 'pc-model', provider: 'anthropic', themeId: 'pc-theme', language: 'de' },
          models: { anthropic: [{ id: 'pc-model' }], ollama: [] },
          keyConfigured: true,
          projects: [{ path: '/home/pc/app', name: 'app', last_opened: 1 }],
          folders: [{ path: '/home/pc/other', name: 'other' }],
          pendingApprovals: [],
          spentTodayUsd: 0,
        };
      if (m === 'prompt.info') return { customInstructions: 'be brief', defaultProfile: 'default', savedPrompts: [] };
      return {};
    };
    await mode.connect(LINK);
    await tick();
    const init = (await mode.handle('app.init', {}, async () => null)) as Record<string, any>;
    expect(init.settings).toMatchObject({ model: 'pc-model', themeId: 'void', language: 'en', customInstructions: 'be brief' });
    expect(init.recentProjects).toEqual([{ path: '/home/pc/app', name: 'app', last_opened: 1 }]);
    expect(init.pcFolders).toEqual([{ path: '/home/pc/other', name: 'other' }]);
    expect(init.models.models).toEqual([{ id: 'pc-model' }]);
    expect(init.portal).toMatchObject({ active: true, pcOnline: true, pcName: 'big-desk', pcVersion: '0.4.0' });
    mode.stop();
  });

  it('opens the window offline when the PC is away', async () => {
    const pc = new FakePc();
    pc.online = false;
    const { mode } = setup(pc);
    await mode.connect(LINK);
    await tick();
    const init = (await mode.handle('app.init', {}, async () => null)) as Record<string, any>;
    expect(init.recentProjects).toEqual([]);
    expect(init.portal.error).toMatch(/offline/);
    mode.stop();
  });

  it('routes settings: looks stay here, the rest goes to the PC with the admin password', async () => {
    const { mode, pc, local, events } = setup();
    pc.answer = (m, p) => (m === 'settings.update' ? { ...p, adminPassword: undefined } : {});
    await mode.connect(LINK);
    await tick();
    const merged = (await mode.handle('settings.update', { themeId: 'neon', language: 'ja', model: 'm2', adminPassword: 'pw' }, async () => null)) as unknown as Record<string, unknown>;
    expect(local()).toMatchObject({ themeId: 'neon', language: 'ja' });
    expect(pc.calls.filter((c) => c.method === 'settings.update')).toEqual([{ method: 'settings.update', params: { model: 'm2', adminPassword: 'pw' } }]);
    expect(merged).toMatchObject({ themeId: 'neon', model: 'm2' });
    expect(events.at(-1)?.[0]).toBe('settings.changed');
    // Only this PC's looks changed: nothing goes to the PC.
    pc.calls.length = 0;
    await mode.handle('settings.update', { themeId: 'void' }, async () => null);
    expect(pc.calls).toEqual([]);
    mode.stop();
  });

  it('answers updates locally and keeps files, git and commands off the other PC', async () => {
    const { mode, pc } = setup();
    await mode.connect(LINK);
    await tick();
    const local = vi.fn(async () => 'here');
    expect(await mode.handle('app.update.check', {}, local)).toBe('here');
    expect(await mode.handle('project.open', { root: '/home/pc/app' }, local)).toMatchObject({ root: '/home/pc/app', name: 'app', remote: true });
    expect(await mode.handle('git.status', {}, local)).toMatchObject({ isRepo: false });
    expect(local).toHaveBeenCalledTimes(1);
    expect(pc.calls).toEqual([]);
    expect(mode.passLocalEvent('app.updating')).toBe(true);
    expect(mode.passLocalEvent('task.updated')).toBe(false);
    mode.stop();
  });
});
