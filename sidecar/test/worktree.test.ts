import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/db.js';
import { worktreePrompt } from '../src/prompts.js';
import { createWorktree, mergeWorktree, removeWorktree, worktreeBranch, worktreeState } from '../src/worktree.js';

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function repo(): string {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'void-wt-')));
  dirs.push(base);
  const root = path.join(base, 'proj');
  fs.mkdirSync(root);
  sh(root, 'init', '-q', '-b', 'main');
  sh(root, 'config', 'user.email', 'test@example.com');
  sh(root, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n');
  sh(root, 'add', '.');
  sh(root, 'commit', '-qm', 'first');
  return root;
}

describe('worktrees', () => {
  it('create a sibling worktree, merge its work back and remove it', async () => {
    const root = repo();
    const dir = await createWorktree(root, 'abc123');
    expect(dir).toBe(path.join(path.dirname(root), 'proj.worktrees', 'abc123'));
    expect(sh(dir, 'branch', '--show-current')).toBe('void/abc123');
    expect(worktreeBranch(dir)).toBe('void/abc123');
    await expect(createWorktree(root, 'abc123')).rejects.toThrow(/exists/);

    // The task's edits stay out of the user's checkout until merged.
    fs.writeFileSync(path.join(dir, 'b.txt'), 'new\n');
    expect(fs.existsSync(path.join(root, 'b.txt'))).toBe(false);
    expect(await worktreeState(root, dir)).toMatchObject({ exists: true, changes: 1, ahead: 0 });

    const merged = await mergeWorktree(root, dir, 'Add b');
    expect(merged.merged).toBe(true);
    expect(fs.readFileSync(path.join(root, 'b.txt'), 'utf8')).toBe('new\n');
    expect(await mergeWorktree(root, dir, 'again')).toEqual({ merged: false, sha: null });

    expect(await removeWorktree(root, dir)).toEqual({ keptBranch: null });
    expect(fs.existsSync(dir)).toBe(false);
    expect(fs.existsSync(path.dirname(dir))).toBe(false);
    expect(await worktreeState(root, dir)).toMatchObject({ exists: false });
  });

  it('undo a conflicting merge and keep an unmerged branch', async () => {
    const root = repo();
    const dir = await createWorktree(root, 'conflict');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'theirs\n');
    fs.writeFileSync(path.join(root, 'a.txt'), 'mine\n');
    sh(root, 'commit', '-qam', 'mine');
    await expect(mergeWorktree(root, dir, 'Theirs')).rejects.toThrow(/undone/);
    expect(fs.readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('mine\n');
    expect(sh(root, 'status', '--porcelain')).toBe('');
    // The task's work is committed on its branch, so removing the folder keeps the branch.
    expect(await removeWorktree(root, dir)).toEqual({ keptBranch: 'void/conflict' });
    expect(sh(root, 'branch', '--list', 'void/conflict')).toContain('void/conflict');
  });

  it('refuse folders that are not a repository top', async () => {
    const root = repo();
    fs.mkdirSync(path.join(root, 'sub'));
    await expect(createWorktree(path.join(root, 'sub'), 'x1')).rejects.toThrow(/top folder/);
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'void-plain-'));
    dirs.push(plain);
    await expect(createWorktree(plain, 'x2')).rejects.toThrow(/Git repository/);
    await expect(createWorktree(root, '../x')).rejects.toThrow(/Invalid/);
  });

  it('store the worktree on the task and tell the agent where to work', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'void-wtdb-'));
    dirs.push(base);
    const store = new Store(path.join(base, 'w.db'));
    const t = store.createTask({ id: 't1', project: '/p/proj', title: 'x', prompt: 'x', model: 'm', state: 'executing', worktree: '/p/proj.worktrees/ab' });
    expect(t.worktree).toBe('/p/proj.worktrees/ab');
    expect(store.updateTask('t1', { worktree: null }).worktree).toBeNull();
    store.close();
    const text = worktreePrompt('/p/proj', '/p/proj.worktrees/ab');
    expect(text).toContain('void/ab');
    expect(text).toContain('never in /p/proj itself');
  });
});
