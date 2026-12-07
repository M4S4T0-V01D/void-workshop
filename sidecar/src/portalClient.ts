import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { relaySource, type UpdateSource } from './updater.js';
import { deriveKeys, open, parsePairingLink, seal, type PairKeys } from './remoteCrypto.js';
import type { SocketFactory, WebSocketLike } from './remote.js';
import { log } from './log.js';

/**
 * Portal mode: this Workshop controls another PC's Workshop through the relay, as a phone running VOID Portal would.
 * It speaks the phone side of remote/PROTOCOL.md, so the other PC's allow-list (REMOTE_METHODS) decides what it may do.
 */

const PING_MS = 30_000;
/** The host sends a heartbeat every 30 s while a phone is online; this much silence means the PC is gone. */
const PC_SILENCE_MS = 75_000;
const LINK_SILENCE_MS = 75_000;
const CONNECT_TIMEOUT_MS = 20_000;
const CALL_TIMEOUT_MS = 30_000;

export interface PortalConfig {
  relayUrl: string;
  /** base64url pairing secret. */
  secret: string;
  pcName: string;
  connectedAt: number;
}

export interface PortalStatus {
  connected: boolean;
  pcOnline: boolean;
  pcName: string;
  relayUrl: string;
}

export class PortalError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

export class PortalClient {
  private ws: WebSocketLike | null = null;
  connected = false;
  pcOnline = false;
  private readonly keys: PairKeys;
  private readonly pending = new Map<string, Pending>();
  private retry = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private stopped = true;
  private lastFrameAt = 0;
  private lastHostAt = 0;
  private connectingSince = 0;

  constructor(
    readonly config: PortalConfig,
    private readonly socket: SocketFactory,
    /** Events from the PC, as the PC emitted them. */
    private readonly onEvent: (event: string, payload: unknown) => void,
    /** Connection or PC presence changed. */
    private readonly onStatus: (s: PortalStatus) => void,
  ) {
    this.keys = deriveKeys(Buffer.from(config.secret, 'base64url'));
  }

  status(): PortalStatus {
    return { connected: this.connected, pcOnline: this.pcOnline, pcName: this.config.pcName, relayUrl: this.config.relayUrl };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
    this.heartbeat = setInterval(() => this.watch(), PING_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.reconnectTimer = this.heartbeat = null;
    const ws = this.ws;
    this.ws = null;
    this.connected = this.pcOnline = false;
    try {
      ws?.close(1000, 'stopped');
    } catch {
      /* already closed */
    }
    this.failPending('offline', 'Disconnected from the other PC.');
  }

  /** Credentials for update downloads through the relay (the same as a paired phone's). */
  updateSource(): UpdateSource {
    return relaySource(this.config.relayUrl.replace(/^ws/, 'http'), {
      'x-void-channel': this.keys.channelId,
      authorization: `Bearer ${this.keys.token}`,
    });
  }

  /** One call on the other PC; rejects at once when it is offline. */
  call(method: string, params: Record<string, unknown> = {}, timeoutMs = CALL_TIMEOUT_MS): Promise<unknown> {
    if (!this.connected) return Promise.reject(new PortalError('offline', 'Not connected to the relay. Check the internet connection.'));
    if (!this.pcOnline) return Promise.reject(new PortalError('offline', `${this.config.pcName} is offline. Start VOID Workshop there.`));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PortalError('timeout', `${this.config.pcName} did not answer.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ type: 'call', id, ts: Date.now(), method, params });
    });
  }

  private failPending(code: string, message: string): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new PortalError(code, message));
      this.pending.delete(id);
    }
  }

  private setPc(online: boolean): void {
    if (online === this.pcOnline) return;
    this.pcOnline = online;
    if (!online) this.failPending('offline', `${this.config.pcName} went offline.`);
    this.onStatus(this.status());
  }

  private watch(): void {
    if (this.stopped) return;
    const now = Date.now();
    if (!this.connected) {
      if (this.ws && now - this.connectingSince > CONNECT_TIMEOUT_MS) this.drop('the relay did not answer');
      else if (!this.ws && !this.reconnectTimer) this.scheduleReconnect();
      return;
    }
    if (now - this.lastFrameAt > LINK_SILENCE_MS) return this.drop('no answer from the relay');
    if (this.pcOnline && now - this.lastHostAt > PC_SILENCE_MS) this.setPc(false);
    this.raw('{"t":"ping"}');
  }

  private drop(why: string): void {
    log.warn(`portal: ${why}, reconnecting`);
    const ws = this.ws;
    this.ws = null;
    const was = this.connected;
    this.connected = false;
    try {
      ws?.close(4002, 'stale');
    } catch {
      /* already gone */
    }
    this.setPc(false);
    if (was) this.onStatus(this.status());
    this.scheduleReconnect();
  }

  private connect(): void {
    if (this.stopped) return;
    const url = `${this.config.relayUrl}/v1/channel/${this.keys.channelId}?role=phone`;
    let ws: WebSocketLike;
    try {
      ws = this.socket(url, { authorization: `Bearer ${this.keys.token}` });
    } catch (err) {
      log.warn(`portal: cannot connect: ${(err as Error).message}`);
      return this.scheduleReconnect();
    }
    this.ws = ws;
    this.connectingSince = Date.now();
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastFrameAt = Date.now();
      this.connected = true;
      this.retry = 0;
      this.onStatus(this.status());
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastFrameAt = Date.now();
      this.onFrame(String(ev.data));
    };
    ws.onerror = () => undefined;
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      const was = this.connected;
      this.connected = false;
      this.setPc(false);
      if (was) this.onStatus(this.status());
      if (ev?.code === 4001) {
        log.info('portal: the other PC removed this device');
        this.stopped = true;
        this.onStatus(this.status());
        return;
      }
      this.scheduleReconnect(ev?.code === 4000 ? 30_000 : 0);
    };
  }

  private scheduleReconnect(min = 0): void {
    if (this.stopped || this.reconnectTimer) return;
    const delay = Math.max(min, Math.min(60_000, 1000 * 2 ** this.retry++)) + Math.random() * 500;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private onFrame(text: string): void {
    let frame: { t?: string; d?: string; role?: string; online?: boolean; kept?: boolean };
    try {
      frame = JSON.parse(text);
    } catch {
      return;
    }
    if (frame.t === 'peer' && frame.role === 'host') {
      if (frame.online) this.lastHostAt = Date.now();
      return this.setPc(!!frame.online);
    }
    if (frame.t !== 'msg' || typeof frame.d !== 'string') return;
    let msg: Record<string, unknown>;
    try {
      msg = open(this.keys, 'h2p', frame.d) as Record<string, unknown>;
    } catch {
      log.warn('portal: dropped a frame that did not decrypt');
      return;
    }
    // Notifications kept for a phone that was away are for phones; the window shows live state instead.
    if (frame.kept) return;
    this.lastHostAt = Date.now();
    this.setPc(true);
    if (msg.type === 'reply' && typeof msg.id === 'string') {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else {
        const e = (msg.error ?? {}) as { code?: string; message?: string };
        p.reject(new PortalError(String(e.code ?? 'remote'), String(e.message ?? 'The other PC refused the request.')));
      }
      return;
    }
    if (msg.type === 'event' && typeof msg.event === 'string') this.onEvent(msg.event, msg.payload);
  }

  private raw(text: string): void {
    if (this.ws && this.connected && this.ws.readyState === 1) {
      try {
        this.ws.send(text);
      } catch {
        /* the close handler reconnects */
      }
    }
  }

  private send(payload: unknown): void {
    this.raw(JSON.stringify({ t: 'msg', d: seal(this.keys, 'p2h', payload) }));
  }
}

/** The saved connection (credentials folder, mode 600), or null. */
export function loadPortalConfig(file: string): PortalConfig | null {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<PortalConfig>;
    if (typeof c.relayUrl !== 'string' || typeof c.secret !== 'string' || !c.relayUrl.startsWith('wss://')) return null;
    return { relayUrl: c.relayUrl, secret: c.secret, pcName: String(c.pcName ?? 'PC').slice(0, 60), connectedAt: Number(c.connectedAt) || Date.now() };
  } catch {
    return null;
  }
}

export function savePortalConfig(file: string, c: PortalConfig | null): void {
  if (!c) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(c, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** A pairing link from the other PC's Settings → VOID Portal, as a connection. */
export function portalConfigFromLink(link: string): PortalConfig {
  let parsed: ReturnType<typeof parsePairingLink>;
  try {
    parsed = parsePairingLink(link.trim());
  } catch {
    throw new PortalError('link', 'That is not a VOID Portal pairing link. Copy it from Settings → VOID Portal on the other PC.');
  }
  if (!/^wss:\/\/[^/?#]+$/.test(parsed.relayUrl)) throw new PortalError('link', 'The relay address in that link is not a wss:// address.');
  return { relayUrl: parsed.relayUrl, secret: parsed.secret.toString('base64url'), pcName: parsed.pcName.slice(0, 60) || 'PC', connectedAt: Date.now() };
}
