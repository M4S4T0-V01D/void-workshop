import fs from 'node:fs';
import { ACTIVE_STATES, type Store } from './db.js';
import { log } from './log.js';
import type { Schedule, Settings } from './settings.js';

export type { Schedule };

/** A run missed while Workshop was closed still happens once if it is at most this late. */
export const CATCH_UP_MS = 6 * 3600_000;
const STATUS_FLAG = 'schedules.status';

export interface ScheduleStatus {
  /** When it last started a task (or tried to), ms. */
  lastRun: number | null;
  lastTaskId: string | null;
  lastError: string | null;
  nextRun: number | null;
}

/** The first run time after [after] (ms, local time). */
export function nextRun(s: Schedule, after: number): number {
  if (s.kind === 'every') return after + s.everyHours * 3600_000;
  const [h, m] = s.time.split(':').map(Number) as [number, number];
  const d = new Date(after);
  d.setSeconds(0, 0);
  d.setHours(h, m);
  for (let i = 0; i < 8; i++) {
    if (d.getTime() > after && (s.days.length === 0 || s.days.includes(d.getDay()))) return d.getTime();
    d.setDate(d.getDate() + 1);
    d.setHours(h, m);
  }
  return d.getTime();
}

interface Deps {
  store: Store;
  settings: () => Settings;
  /** Starts the task like task.start; returns its id. */
  start: (s: Schedule) => Promise<string>;
  emit: (event: string, payload: unknown) => void;
  now?: () => number;
}

/** Starts scheduled tasks while Workshop runs. Desktop only: the phone neither sees nor changes schedules. */
export class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(private readonly deps: Deps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  start(intervalMs = 30_000): void {
    this.timer ??= setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private load(): Record<string, ScheduleStatus> {
    return this.deps.store.getFlag<Record<string, ScheduleStatus>>(STATUS_FLAG) ?? {};
  }

  /** Every schedule's last and next run. */
  status(): Record<string, ScheduleStatus> {
    const saved = this.load();
    const out: Record<string, ScheduleStatus> = {};
    for (const s of this.deps.settings().schedules) {
      const st = saved[s.id] ?? { lastRun: null, lastTaskId: null, lastError: null, nextRun: null };
      out[s.id] = { ...st, nextRun: s.enabled ? nextRun(s, st.lastRun ?? this.now()) : null };
    }
    return out;
  }

  /** Start what is due. A schedule seen for the first time counts from now; a run still working is not doubled. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = this.now();
      const saved = this.load();
      const schedules = this.deps.settings().schedules;
      const next: Record<string, ScheduleStatus> = {};
      let changed = Object.keys(saved).some((id) => !schedules.some((s) => s.id === id));
      for (const s of schedules) {
        const st = saved[s.id] ?? { lastRun: null, lastTaskId: null, lastError: null, nextRun: null };
        next[s.id] = st;
        if (st.lastRun === null) {
          next[s.id] = { ...st, lastRun: now };
          changed = true;
          continue;
        }
        if (!s.enabled) continue;
        const due = nextRun(s, st.lastRun);
        if (due > now) continue;
        changed = true;
        if (now - due > CATCH_UP_MS) {
          // Missed long ago (Workshop was closed): wait for the next time instead.
          next[s.id] = { ...st, lastRun: now };
          continue;
        }
        const running = st.lastTaskId ? this.deps.store.getTask(st.lastTaskId) : null;
        if (running && ACTIVE_STATES.includes(running.state)) {
          next[s.id] = { ...st, lastRun: now, lastError: 'Skipped: the previous run is still working.' };
          continue;
        }
        next[s.id] = await this.run(s, now, st);
      }
      if (changed) {
        this.deps.store.setFlag(STATUS_FLAG, next);
        this.deps.emit('schedules.changed', this.status());
      }
    } catch (err) {
      log.warn(`schedules: ${(err as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private async run(s: Schedule, now: number, st: ScheduleStatus): Promise<ScheduleStatus> {
    if (!fs.existsSync(s.root)) return { ...st, lastRun: now, lastError: 'The project folder is gone.' };
    try {
      const taskId = await this.deps.start(s);
      log.info(`schedules: started "${s.name}" as ${taskId}`);
      return { lastRun: now, lastTaskId: taskId, lastError: null, nextRun: null };
    } catch (err) {
      log.warn(`schedules: "${s.name}" did not start: ${(err as Error).message}`);
      return { ...st, lastRun: now, lastError: (err as Error).message.slice(0, 300) };
    }
  }

  /** The Run now button: start it at once (also counts as its last run). */
  async runNow(id: string): Promise<ScheduleStatus> {
    const s = this.deps.settings().schedules.find((x) => x.id === id);
    if (!s) throw new Error('That schedule is gone.');
    const saved = this.load();
    const st = await this.run(s, this.now(), saved[id] ?? { lastRun: null, lastTaskId: null, lastError: null, nextRun: null });
    this.deps.store.setFlag(STATUS_FLAG, { ...saved, [id]: st });
    this.deps.emit('schedules.changed', this.status());
    if (st.lastError) throw new Error(st.lastError);
    return this.status()[id]!;
  }
}
