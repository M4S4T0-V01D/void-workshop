import fs from 'node:fs';
import path from 'node:path';
import { git, gitStatus } from './git.js';

/**
 * Tasks that work in their own git worktree: a sibling folder `<project>.worktrees/<id>` on the branch
 * `void/<id>`, so several tasks can change the same project at once without touching each other's files
 * or the user's checkout. Merge brings the branch back; Remove deletes the folder.
 */

export const worktreeBranch = (dir: string) => `void/${path.basename(dir)}`;

export interface WorktreeState {
  dir: string;
  branch: string;
  exists: boolean;
  /** Uncommitted files in the worktree. */
  changes: number;
  /** Commits on the branch that the project's checkout does not have yet. */
  ahead: number;
}

/** Make a worktree for a new task off the project's current commit; returns its folder. */
export async function createWorktree(root: string, id: string): Promise<string> {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('Invalid worktree name');
  const st = await gitStatus(root);
  if (!st.isRepo || !st.head) throw new Error('A worktree needs a Git repository with at least one commit.');
  const top = (await git(root, ['rev-parse', '--show-toplevel'])).stdout.trim();
  if (fs.realpathSync(top) !== fs.realpathSync(root)) throw new Error('Open the repository’s top folder to use worktrees.');
  const dir = path.join(path.dirname(root), `${path.basename(root)}.worktrees`, id);
  if (fs.existsSync(dir)) throw new Error(`${dir} already exists.`);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const add = await git(root, ['worktree', 'add', '-b', worktreeBranch(dir), dir, 'HEAD'], { timeoutMs: 120_000 });
  if (add.code !== 0) throw new Error(`git worktree add failed: ${add.stderr.trim()}`);
  return dir;
}

export async function worktreeState(root: string, dir: string): Promise<WorktreeState> {
  const branch = worktreeBranch(dir);
  if (!fs.existsSync(dir)) return { dir, branch, exists: false, changes: 0, ahead: 0 };
  const st = await gitStatus(dir);
  const count = await git(root, ['rev-list', '--count', `HEAD..${branch}`]);
  return { dir, branch, exists: true, changes: st.files.length, ahead: count.code === 0 ? Number(count.stdout.trim()) || 0 : 0 };
}

/**
 * Commit what the task left uncommitted, then merge its branch into the project's current branch.
 * A conflict is aborted, leaving the checkout as it was.
 */
export async function mergeWorktree(root: string, dir: string, message: string, author: Record<string, string> = {}): Promise<{ merged: boolean; sha: string | null }> {
  const branch = worktreeBranch(dir);
  if (!fs.existsSync(dir)) throw new Error('The worktree folder is gone.');
  const st = await gitStatus(dir);
  if (st.files.some((f) => f.conflicted)) throw new Error('The worktree has unresolved conflicts.');
  if (st.files.length) {
    const add = await git(dir, ['add', '-A']);
    if (add.code !== 0) throw new Error(`git add failed: ${add.stderr.trim()}`);
    const commit = await git(dir, ['commit', '--no-verify', '-F', '-'], { input: message.trim() || 'Changes from a Workshop task', env: author });
    if (commit.code !== 0) throw new Error(`git commit failed: ${commit.stderr.trim() || commit.stdout.trim()}`);
  }
  const ahead = await git(root, ['rev-list', '--count', `HEAD..${branch}`]);
  if (ahead.code !== 0) throw new Error(`The branch ${branch} is gone.`);
  if (Number(ahead.stdout.trim()) === 0) return { merged: false, sha: null };
  const merge = await git(root, ['merge', '--no-ff', '--no-edit', branch], { timeoutMs: 120_000, env: author });
  if (merge.code !== 0) {
    await git(root, ['merge', '--abort']);
    const why = (merge.stdout + merge.stderr).trim().split('\n').slice(-4).join('\n');
    throw new Error(`The merge did not go through and was undone; your checkout is unchanged.\n${why}`);
  }
  return { merged: true, sha: (await git(root, ['rev-parse', 'HEAD'])).stdout.trim() };
}

/** Delete the worktree folder (and its uncommitted changes). The branch goes too when it is merged; otherwise it is kept. */
export async function removeWorktree(root: string, dir: string): Promise<{ keptBranch: string | null }> {
  const branch = worktreeBranch(dir);
  if (fs.existsSync(dir)) {
    const rm = await git(root, ['worktree', 'remove', '--force', dir], { timeoutMs: 120_000 });
    if (rm.code !== 0) throw new Error(`git worktree remove failed: ${rm.stderr.trim()}`);
  }
  await git(root, ['worktree', 'prune']);
  try {
    fs.rmdirSync(path.dirname(dir)); // the <project>.worktrees folder, once empty
  } catch {
    /* not empty or gone */
  }
  const exists = (await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
  if (!exists) return { keptBranch: null };
  const del = await git(root, ['branch', '-d', branch]);
  return { keptBranch: del.code === 0 ? null : branch };
}
