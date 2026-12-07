import path from 'node:path';
import { z } from 'zod';
import { APP_VERSION } from './config.js';
import { dayKey } from './budget.js';
import { REMOTE_SETTINGS } from './remote.js';
import { PortalClient, PortalError, loadPortalConfig, portalConfigFromLink, savePortalConfig, type PortalStatus } from './portalClient.js';
import type { SocketFactory } from './remote.js';
import type { Settings } from './settings.js';
import type { UpdateSource } from './updater.js';
import { log } from './log.js';

/** Settings each PC keeps for itself: how this window looks and starts, never the other PC's. */
const LOCAL_SETTINGS = ['themeId', 'runInBackground', 'startAtLogin'];
/** The settings the other PC owns and shows here. */
const PC_SETTINGS = REMOTE_SETTINGS.filter((k) => !LOCAL_SETTINGS.includes(k));
/** Methods answered on this PC in Portal mode (the rest go to the other PC). */
const LOCAL_METHODS = new Set(['app.update.check', 'app.update.install', 'app.update.dismiss', 'remote.status', 'remote.setRelay']);
/** Local events the window still hears in Portal mode (updates of this PC's own app); the others come from the other PC. */
const LOCAL_EVENTS = new Set(['app.updating', 'app.restart', 'portal.status']);

interface PcState {
  pc: string;
  version: string;
  settings: Record<string, unknown>;
  models: { anthropic: unknown[]; ollama: unknown[] };
  keyConfigured: boolean;
  subscription: unknown;
  planLimited: unknown;
  planUsage: unknown;
  billingBlocked: unknown;
  spentTodayUsd: number;
  projects: Array<{ path: string; name: string; last_opened: number }>;
  folders: Array<{ path: string; name: string }>;
  pendingApprovals: unknown[];
  sandbox: unknown;
  admin: unknown;
}

export interface PortalHost {
  settings(): Settings;
  updateLocalSettings(patch: Record<string, unknown>): Promise<Settings>;
  localInit(): Promise<Record<string, unknown>>;
  emitToWindow(event: string, payload: unknown): void;
  /** Portal mode began (true) or ended (false): stop or restart this PC's own background work. */
  modeChanged(active: boolean): void;
}

/** This Workshop as a remote control for another PC's Workshop (portalClient.ts speaks the protocol). */
export class PortalMode {
  private client: PortalClient | null = null;
  private pcSettings: Record<string, unknown> = {};

  constructor(
    private readonly file: string,
    private readonly host: PortalHost,
    private readonly socket: SocketFactory,
  ) {}

  get active(): boolean {
    return !!this.client;
  }

  /** At start: reconnect a saved connection. */
  resume(): boolean {
    const config = loadPortalConfig(this.file);
    if (!config) return false;
    this.begin(config);
    return true;
  }

  stop(): void {
    this.client?.stop();
  }

  updateSource(): UpdateSource | null {
    return this.client?.updateSource() ?? null;
  }

  status(): (PortalStatus & { active: true }) | { active: false } {
    return this.client ? { active: true, ...this.client.status() } : { active: false };
  }

  private begin(config: ReturnType<typeof portalConfigFromLink>): void {
    this.client = new PortalClient(
      config,
      this.socket,
      (event, payload) => this.onPcEvent(event, payload),
      (s) => this.host.emitToWindow('portal.status', { active: true, ...s }),
    );
    this.client.start();
    this.host.modeChanged(true);
  }

  async connect(link: string): Promise<unknown> {
    const config = portalConfigFromLink(link);
    this.client?.stop();
    savePortalConfig(this.file, config);
    this.begin(config);
    log.info(`portal: controlling ${config.pcName} through ${config.relayUrl}`);
    return this.status();
  }

  disconnect(): unknown {
    if (!this.client) return this.status();
    this.client.stop();
    this.client = null;
    this.pcSettings = {};
    savePortalConfig(this.file, null);
    log.info('portal: disconnected; back to this PC');
    this.host.modeChanged(false);
    this.host.emitToWindow('portal.status', this.status());
    return this.status();
  }

  /** Window events in Portal mode: only this PC's own update events; the other PC's arrive through onPcEvent. */
  passLocalEvent(event: string): boolean {
    return LOCAL_EVENTS.has(event);
  }

  private onPcEvent(event: string, payload: unknown): void {
    if (event === 'settings.changed' && payload && typeof payload === 'object') {
      this.keepPcSettings(payload as Record<string, unknown>);
      return this.host.emitToWindow('settings.changed', this.mergedSettings());
    }
    this.host.emitToWindow(event, payload);
  }

  private keepPcSettings(s: Record<string, unknown>): void {
    for (const k of PC_SETTINGS) if (s[k] !== undefined) this.pcSettings[k] = s[k];
  }

  private mergedSettings(): Settings {
    return { ...this.host.settings(), ...this.pcSettings } as Settings;
  }

  /** One window call in Portal mode. */
  async handle(method: string, params: Record<string, unknown>, local: (m: string, p: unknown) => Promise<unknown>): Promise<unknown> {
    const client = this.client!;
    if (LOCAL_METHODS.has(method)) return local(method, params);
    switch (method) {
      case 'app.init':
        return this.init(client);
      case 'settings.get':
        return this.mergedSettings();
      case 'settings.update':
        return this.updateSettings(client, params);
      case 'project.recent':
        return ((await client.call('remote.state')) as PcState).projects;
      case 'project.open': {
        const { root } = z.object({ root: z.string().min(1).max(4096) }).parse(params);
        // The folder lives on the other PC: nothing to read here, and no files, git or commands from this window.
        return {
          root,
          name: path.basename(root),
          permissions: { extraPaths: [], networkDomains: [] },
          git: { isRepo: false, root: null, branch: null, head: null, upstream: null, ahead: 0, behind: 0, files: [], dirty: false },
          commands: [],
          remote: true,
        };
      }
      case 'git.status':
        return { isRepo: false, root: null, branch: null, head: null, upstream: null, ahead: 0, behind: 0, files: [], dirty: false };
      case 'ollama.status':
        return { ok: false, remote: true };
      default:
        return client.call(method, params);
    }
  }

  private async updateSettings(client: PortalClient, params: Record<string, unknown>): Promise<Settings> {
    const mine: Record<string, unknown> = {};
    const theirs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params)) {
      if (k === 'adminPassword') theirs[k] = v;
      else if (PC_SETTINGS.includes(k)) theirs[k] = v;
      else mine[k] = v;
    }
    if (Object.keys(mine).length) await this.host.updateLocalSettings(mine);
    if (Object.keys(theirs).some((k) => k !== 'adminPassword')) this.keepPcSettings((await client.call('settings.update', theirs)) as Record<string, unknown>);
    const merged = this.mergedSettings();
    this.host.emitToWindow('settings.changed', merged);
    return merged;
  }

  /** What the window needs at start, from the other PC's state (as VOID Portal's home screen gets it). */
  private async init(client: PortalClient): Promise<unknown> {
    const local = await this.host.localInit();
    const portal = this.status();
    let pc: PcState;
    try {
      pc = (await client.call('remote.state')) as PcState;
    } catch (err) {
      // Offline: the window opens anyway and waits for the PC (a portal.status event asks it to load again).
      if (!(err instanceof PortalError)) throw err;
      return { ...local, recentProjects: [], pendingApprovals: [], portal: { ...portal, error: err.message }, pcFolders: [] };
    }
    this.keepPcSettings(pc.settings);
    // The long settings are left out of the state snapshot; prompt.info carries the ones the window shows.
    try {
      const info = (await client.call('prompt.info')) as Record<string, unknown>;
      this.keepPcSettings({ customInstructions: info.customInstructions, defaultProfile: info.defaultProfile, savedPrompts: info.savedPrompts });
    } catch {
      /* an older PC: the defaults stay */
    }
    const settings = this.mergedSettings();
    const models = settings.provider === 'ollama' ? pc.models.ollama : pc.models.anthropic;
    if (pc.pc && client.config.pcName !== pc.pc) {
      client.config.pcName = pc.pc.slice(0, 60);
      savePortalConfig(this.file, client.config);
    }
    return {
      ...local,
      settings,
      auth: { configured: pc.keyConfigured, backend: null, fingerprint: null, formatOk: true, secretServiceAvailable: false, problem: null },
      subscription: pc.subscription,
      planLimited: pc.planLimited,
      planUsage: pc.planUsage,
      models: { models, checkedAt: Date.now() },
      lastVerify: null,
      billingBlocked: pc.billingBlocked,
      spentTodayUsd: pc.spentTodayUsd,
      today: dayKey(),
      recentProjects: pc.projects,
      pcFolders: pc.folders ?? [],
      pendingApprovals: pc.pendingApprovals,
      sandbox: pc.sandbox,
      admin: pc.admin,
      portal: { ...this.status(), pcVersion: pc.version, version: APP_VERSION },
    };
  }
}
