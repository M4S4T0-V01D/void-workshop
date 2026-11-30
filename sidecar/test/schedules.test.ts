import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Store } from '../src/db.js';
import { CATCH_UP_MS, Scheduler, nextRun } from '../src/schedules.js';
import { DEFAULT_SETTINGS, SettingsSchema, type Schedule, type Settings } from '../src/settings.js';

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: 'nightly',
  name: 'Nightly check',
  enabled: true,
  root: os.tmpdir(),
  prompt: 'Run the tests.',
  profile: '',
  mode: 'auto',
  kind: 'at',
  everyHours: 24,
  time: '09:30',
  days: [],
  ...over,
});
const at = (y: number, mo: number, d: number, h = 0, m = 0) => new Date(y, mo - 1, d, h, m).getTime();

describe('schedules', () => {
  it('find the next run by interval, time of day and weekday', () => {
    expect(nextRun(schedule({ kind: 'every', everyHours: 3 }), 1000)).toBe(1000 + 3 * 3600_000);
    // 2026-11-30 is a Monday.
    expect(nextRun(schedule({}), at(2026, 11, 30, 8))).toBe(at(2026, 11, 30, 9, 30));
    expect(nextRun(schedule({}), at(2026, 11, 30, 9, 30))).toBe(at(2026, 12, 1, 9, 30));
    expect(nextRun(schedule({ days: [5] }), at(2026, 11, 30, 10))).toBe(at(2026, 12, 4, 9, 30));
    expect(nextRun(schedule({ days: [1] }), at(2026, 11, 30, 10))).toBe(at(2026, 12, 7, 9, 30));
  });

  it('validate', () => {
    const list = SettingsSchema.shape.schedules;
    expect(list.safeParse([schedule({})]).success).toBe(true);
    expect(list.safeParse([schedule({}), schedule({})]).success).toBe(false);
    expect(list.safeParse([schedule({ time: '24:00' })]).success).toBe(false);
    expect(list.safeParse([schedule({ prompt: '  ' })]).success).toBe(false);
    expect(list.safeParse([schedule({ everyHours: 0 })]).success).toBe(false);
  });

  it('start due tasks once, skip a run still working and long-missed runs', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'void-sched-'));
    const store = new Store(path.join(dir, 'w.db'));
    let now = at(2026, 11, 30, 8);
    let settings: Settings = { ...DEFAULT_SETTINGS, schedules: [schedule({ root: dir })] };
    const started: string[] = [];
    const events: unknown[] = [];
    const sched = new Scheduler({
      store,
      settings: () => settings,
      emit: (_e, p) => events.push(p),
      now: () => now,
      start: async (s) => {
        const t = store.createTask({ id: `t${started.length}`, project: s.root, title: s.name, prompt: s.prompt, model: 'm', state: 'executing', profile: '' });
        started.push(t.id);
        return t.id;
      },
    });
    // First sight counts from now: nothing runs yet.
    await sched.tick();
    expect(started).toEqual([]);
    expect(sched.status().nightly?.nextRun).toBe(at(2026, 11, 30, 9, 30));
    now = at(2026, 11, 30, 9, 31);
    await sched.tick();
    await sched.tick();
    expect(started).toEqual(['t0']);
    expect(sched.status().nightly).toMatchObject({ lastTaskId: 't0', lastError: null, nextRun: at(2026, 12, 1, 9, 30) });
    // Next day the first run is still working: skipped, not doubled.
    now = at(2026, 12, 1, 9, 31);
    await sched.tick();
    expect(started).toEqual(['t0']);
    expect(sched.status().nightly?.lastError).toMatch(/still working/);
    store.updateTask('t0', { state: 'completed' });
    // Workshop was closed for longer than the catch-up window: wait for the next time.
    now = at(2026, 12, 2, 9, 30) + CATCH_UP_MS + 60_000;
    await sched.tick();
    expect(started).toEqual(['t0']);
    // Disabled schedules never run; Run now still works.
    settings = { ...settings, schedules: [schedule({ root: dir, enabled: false })] };
    now = at(2026, 12, 5, 9, 31);
    await sched.tick();
    expect(started).toEqual(['t0']);
    expect(sched.status().nightly?.nextRun).toBeNull();
    await sched.runNow('nightly');
    expect(started).toEqual(['t0', 't1']);
    await expect(sched.runNow('gone')).rejects.toThrow(/gone/);
    // A missing project folder is reported, not started.
    settings = { ...settings, schedules: [schedule({ root: path.join(dir, 'nope') })] };
    await expect(sched.runNow('nightly')).rejects.toThrow(/folder/);
    expect(events.length).toBeGreaterThan(0);
    store.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
