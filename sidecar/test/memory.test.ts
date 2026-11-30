import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addFact, deleteFact, readMemory, saveMemory, updateProject } from '../src/memory.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));
  fs.writeFileSync(path.join(root, 'MEMORY.txt'), 'Last updated: 2026-01-01\n');
  const db = new DatabaseSync(path.join(root, 'memory.db'));
  db.exec(`CREATE TABLE projects (name TEXT PRIMARY KEY, path TEXT NOT NULL, category TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL, tech_stack TEXT, last_touched TEXT);
    CREATE TABLE facts (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT, date TEXT, category TEXT NOT NULL, detail TEXT NOT NULL);`);
  db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?, ?, ?)').run(path.basename(root), '.', 'app', 'active', 'A test', null, null);
  db.prepare('INSERT INTO facts (project, date, category, detail) VALUES (?, ?, ?, ?)').run('other', '2026-01-01', 'bugfix', 'Not ours');
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('project memory', () => {
  it('reads MEMORY.txt and this project’s row and facts', () => {
    const m = readMemory(root);
    expect(m.text).toContain('Last updated');
    expect(m.db?.project?.status).toBe('active');
    expect(m.db?.facts).toEqual([]);
    expect(m.db?.categories).toEqual(['bugfix']);
  });

  it('saves only when the file did not change meanwhile', () => {
    const m = readMemory(root);
    const { mtimeMs } = saveMemory(root, 'new text\n', m.mtimeMs);
    expect(fs.readFileSync(path.join(root, 'MEMORY.txt'), 'utf8')).toBe('new text\n');
    expect(() => saveMemory(root, 'again', m.mtimeMs - 10_000)).toThrow(/changed/);
    expect(readMemory(root).mtimeMs).toBe(mtimeMs);
  });

  it('adds, lists and deletes facts and updates the project row', () => {
    const f = addFact(root, 'decision', 'Use worktrees');
    expect(f.project).toBe(path.basename(root));
    expect(readMemory(root).db?.facts.map((x) => x.detail)).toEqual(['Use worktrees']);
    deleteFact(root, f.id);
    // Another project's fact stays: this project only deletes its own.
    deleteFact(root, 1);
    expect(readMemory(root).db?.facts).toEqual([]);
    const db = new DatabaseSync(path.join(root, 'memory.db'), { readOnly: true });
    expect(db.prepare('SELECT count(*) AS n FROM facts').get()).toEqual({ n: 1 });
    db.close();
    expect(updateProject(root, { status: 'shipped', summary: 'Done' }).status).toBe('shipped');
  });

  it('says when there is no memory', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'nomem-'));
    expect(() => readMemory(empty)).toThrow(/No MEMORY.txt/);
    fs.rmSync(empty, { recursive: true });
  });
});
