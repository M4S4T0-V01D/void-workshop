import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/db.js';
import { handoffPrompt } from '../src/export.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function store(): Store {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'void-sessions-'));
  dirs.push(base);
  return new Store(path.join(base, 's.db'));
}

const task = (s: Store, id: string) => s.createTask({ id, project: '/p', title: id, prompt: `do ${id}`, model: 'm', state: 'idle' });

describe('session list', () => {
  it('put pinned sessions first and keep archived ones apart', () => {
    const s = store();
    for (const id of ['a', 'b', 'c', 'd']) task(s, id);
    const db = (s as unknown as { db: { prepare: (q: string) => { run: (...a: unknown[]) => void } } }).db;
    ['a', 'b', 'c', 'd'].forEach((id, i) => db.prepare('UPDATE tasks SET created_at = ? WHERE id = ?').run(1000 + i, id));
    expect(s.listTasks('/p').map((t) => t.id)).toEqual(['d', 'c', 'b', 'a']);

    s.updateTask('a', { pinned_at: 5 });
    s.updateTask('b', { pinned_at: 9 });
    s.updateTask('c', { archived_at: 7 });
    expect(s.listTasks('/p').map((t) => t.id)).toEqual(['b', 'a', 'd']);
    expect(s.listTasks('/p', 100, true).map((t) => t.id)).toEqual(['c']);

    s.updateTask('c', { archived_at: null });
    expect(s.listTasks('/p').map((t) => t.id)).toEqual(['b', 'a', 'd', 'c']);
    s.close();
  });

  it('hand a session off with its asks, last replies, todos and changed files', () => {
    const s = store();
    const row = task(s, 'h');
    s.addEvent('h', 'user', { text: 'do h' });
    s.addEvent('h', 'assistant', { text: 'Started on the parser.' });
    s.addEvent('h', 'user', { text: 'also add tests' });
    s.addEvent('h', 'todos', {
      items: [
        { subject: 'Parser', status: 'completed' },
        { subject: 'Tests', status: 'in_progress' },
      ],
    });
    s.addEvent('h', 'assistant', { text: 'Tests are half done.' });
    const text = handoffPrompt(row, s.events('h'), [{ path: 'src/parse.ts', status: 'modified' }]);
    expect(text).toContain('"h"');
    expect(text).toContain('## What I asked\n\ndo h');
    expect(text).toContain('- also add tests');
    expect(text).not.toContain('- do h');
    expect(text).toContain('Tests are half done.');
    expect(text).toContain('- [x] Parser');
    expect(text).toContain('- [~] Tests');
    expect(text).toContain('- src/parse.ts (modified)');
    s.close();
  });
});
