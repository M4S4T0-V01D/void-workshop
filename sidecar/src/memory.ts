import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { findProjectMemory } from './prompts.js';

/** MEMORY.txt files bigger than this are shown but not edited here (a text box gets slow). */
export const MAX_MEMORY_BYTES = 2_000_000;
const MAX_FACTS = 500;

export interface MemoryFact {
  id: number;
  project: string | null;
  date: string | null;
  category: string;
  detail: string;
}

export interface MemoryProject {
  name: string;
  path: string;
  category: string;
  status: string;
  summary: string;
  tech_stack: string | null;
  last_touched: string | null;
}

export interface MemoryView {
  file: string;
  text: string;
  mtimeMs: number;
  /** Too big to edit here. */
  tooBig: boolean;
  /** memory.db beside it, when it has the projects and facts tables. */
  db: { path: string; project: MemoryProject | null; facts: MemoryFact[]; categories: string[] } | null;
}

export class MemoryError extends Error {
  constructor(
    readonly code: 'none' | 'stale' | 'too-big' | 'no-db' | 'no-project',
    message: string,
  ) {
    super(message);
  }
}

function locate(root: string): { file: string; db: string | null } {
  const m = findProjectMemory(root);
  if (!m) throw new MemoryError('none', 'No MEMORY.txt in this project or a folder above it.');
  return m;
}

/** The projects row for [root]: its path relative to the memory folder, else its folder name. */
function projectRow(db: DatabaseSync, memDir: string, root: string): MemoryProject | null {
  const rel = path.relative(memDir, root) || '.';
  const rows = db.prepare('SELECT * FROM projects WHERE path IN (?, ?, ?) OR name = ? LIMIT 1').all(rel, `./${rel}`, root, path.basename(root));
  return (rows[0] as unknown as MemoryProject | undefined) ?? null;
}

function hasTables(db: DatabaseSync): boolean {
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('projects', 'facts')").all();
  return names.length === 2;
}

function withDb<T>(file: string, readOnly: boolean, fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    return fn(db);
  } finally {
    db.close();
  }
}

export function readMemory(root: string): MemoryView {
  const m = locate(root);
  const stat = fs.statSync(m.file);
  const tooBig = stat.size > MAX_MEMORY_BYTES;
  const text = tooBig ? fs.readFileSync(m.file, 'utf8').slice(0, MAX_MEMORY_BYTES) : fs.readFileSync(m.file, 'utf8');
  let db: MemoryView['db'] = null;
  if (m.db) {
    try {
      db = withDb(m.db, true, (d) => {
        if (!hasTables(d)) return null;
        const project = projectRow(d, path.dirname(m.file), root);
        const facts = (
          project
            ? d.prepare('SELECT * FROM facts WHERE project = ? ORDER BY date DESC, id DESC LIMIT ?').all(project.name, MAX_FACTS)
            : d.prepare('SELECT * FROM facts ORDER BY date DESC, id DESC LIMIT ?').all(MAX_FACTS)
        ) as unknown as MemoryFact[];
        const categories = (d.prepare('SELECT DISTINCT category FROM facts ORDER BY category').all() as Array<{ category: string }>).map((r) => r.category);
        return { path: m.db!, project, facts, categories };
      });
    } catch {
      db = null;
    }
  }
  return { file: m.file, text, mtimeMs: stat.mtimeMs, tooBig, db };
}

/** Write MEMORY.txt, unless it changed since [mtimeMs] (an agent may have updated it meanwhile). */
export function saveMemory(root: string, text: string, mtimeMs: number): { mtimeMs: number } {
  const m = locate(root);
  const stat = fs.statSync(m.file);
  if (stat.size > MAX_MEMORY_BYTES || Buffer.byteLength(text) > MAX_MEMORY_BYTES) throw new MemoryError('too-big', 'MEMORY.txt is too big to edit here.');
  if (Math.abs(stat.mtimeMs - mtimeMs) > 1) throw new MemoryError('stale', 'MEMORY.txt changed since it was opened. Reload it first.');
  const tmp = `${m.file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: stat.mode & 0o777 });
  fs.renameSync(tmp, m.file);
  return { mtimeMs: fs.statSync(m.file).mtimeMs };
}

function writableDb<T>(root: string, fn: (db: DatabaseSync, project: MemoryProject | null) => T): T {
  const m = locate(root);
  if (!m.db) throw new MemoryError('no-db', 'There is no memory.db beside MEMORY.txt.');
  return withDb(m.db, false, (d) => {
    if (!hasTables(d)) throw new MemoryError('no-db', 'memory.db has no projects and facts tables.');
    return fn(d, projectRow(d, path.dirname(m.file), root));
  });
}

const today = () => new Date().toISOString().slice(0, 10);

export function addFact(root: string, category: string, detail: string): MemoryFact {
  return writableDb(root, (d, project) => {
    const r = d.prepare('INSERT INTO facts (project, date, category, detail) VALUES (?, ?, ?, ?)').run(project?.name ?? null, today(), category, detail);
    return d.prepare('SELECT * FROM facts WHERE id = ?').get(Number(r.lastInsertRowid)) as unknown as MemoryFact;
  });
}

export function deleteFact(root: string, id: number): void {
  writableDb(root, (d, project) => {
    // Only this project's facts (or any, for a folder with no project row), like the list shows.
    if (project) d.prepare('DELETE FROM facts WHERE id = ? AND project = ?').run(id, project.name);
    else d.prepare('DELETE FROM facts WHERE id = ?').run(id);
  });
}

export function updateProject(root: string, patch: { status: string; summary: string }): MemoryProject {
  return writableDb(root, (d, project) => {
    if (!project) throw new MemoryError('no-project', 'memory.db has no row for this project.');
    d.prepare('UPDATE projects SET status = ?, summary = ?, last_touched = ? WHERE name = ?').run(patch.status, patch.summary, today(), project.name);
    return d.prepare('SELECT * FROM projects WHERE name = ?').get(project.name) as unknown as MemoryProject;
  });
}
