import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../types';
import { fitWithin } from '../pictures';

const call = vi.fn();
vi.mock('../api', () => ({ call: (...a: unknown[]) => call(...a), errorText: (e: unknown) => String((e as Error)?.message ?? e) }));

const { TaskList } = await import('./LeftPanel');
const { UsageDialog, weighted } = await import('./UsageDialog');
const { ImageLightbox } = await import('./Conversation');
const { Composer } = await import('./Composer');

const task = (id: string, title: string): Task => ({ id, title, prompt: title, state: 'completed', cost_usd: 0, created_at: Date.now() }) as unknown as Task;

const actions = () => ({ onContinue: vi.fn(), onHandoff: vi.fn(), onFinish: vi.fn(), onStop: vi.fn(), onNote: vi.fn() });

beforeEach(() => call.mockReset());
afterEach(cleanup);

describe('session search', () => {
  it('lists sessions, then searches the project after a pause and shows the snippet', async () => {
    vi.useFakeTimers();
    try {
      call.mockResolvedValue([{ task: task('b', 'Found it'), snippet: '…the login bug' }]);
      const onSelect = vi.fn();
      render(<TaskList root="/p" tasks={[task('a', 'First'), task('b', 'Found it')]} activeId={null} onSelect={onSelect} actions={actions()} />);
      expect(screen.getByText('First')).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Search sessions'), { target: { value: 'l' } });
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(call).not.toHaveBeenCalled(); // one letter is not a search
      fireEvent.change(screen.getByLabelText('Search sessions'), { target: { value: 'login' } });
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(call).toHaveBeenCalledWith('task.search', { query: 'login', root: '/p' });
      expect(screen.queryByText('First')).toBeNull();
      expect(screen.getByText('…the login bug')).toBeTruthy();
      fireEvent.click(screen.getByText('Found it'));
      expect(onSelect).toHaveBeenCalledWith('b');
      fireEvent.click(screen.getByLabelText('Clear search'));
      expect(screen.getByText('First')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session menu', () => {
  it('puts pinned sessions first, hides archived ones and acts from the right-click menu', async () => {
    const acts = actions();
    const pinned = { ...task('p', 'Pinned one'), pinned_at: 5 };
    const gone = { ...task('g', 'Archived one'), archived_at: 5 };
    const running = { ...task('r', 'Running one'), state: 'executing' } as Task;
    call.mockResolvedValue({});
    render(<TaskList root="/p" tasks={[task('a', 'Plain'), pinned, gone, running]} activeId={null} onSelect={vi.fn()} actions={acts} />);
    expect(screen.queryByText('Archived one')).toBeNull();
    const titles = [...document.querySelectorAll('.task-row .title')].map((e) => e.textContent);
    expect(titles).toEqual(['Pinned one', 'Plain', 'Running one']);

    fireEvent.contextMenu(screen.getByText('Plain'));
    fireEvent.click(screen.getByText('Continue'));
    expect(acts.onContinue).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));

    fireEvent.contextMenu(screen.getByText('Plain'));
    fireEvent.click(screen.getByText('Pin to top'));
    expect(call).toHaveBeenCalledWith('task.update', { taskId: 'a', pinned: true });

    // A working session can be stopped but not continued or archived.
    fireEvent.contextMenu(screen.getByText('Running one'));
    expect((screen.getByText('Continue').closest('button') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText('Archive').closest('button') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Stop'));
    expect(acts.onStop).toHaveBeenCalled();

    fireEvent.contextMenu(screen.getByText('Plain'));
    fireEvent.click(screen.getByText('Rename'));
    const input = screen.getByLabelText('Session name');
    fireEvent.change(input, { target: { value: 'Better name' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(call).toHaveBeenCalledWith('task.update', { taskId: 'a', title: 'Better name' });
  });
});

describe('usage dashboard', () => {
  it('weights output and cache writes up and cache reads down', () => {
    expect(weighted({ cost: 0, input: 10, cacheWrite: 4, cacheRead: 100, output: 2 })).toBe(10 + 5 + 10 + 10);
  });

  it('shows per-model rows with their share of the weight', async () => {
    call.mockResolvedValue({
      today: '2026-10-24',
      spentTodayUsd: 0,
      days: [{ day: '2026-10-24', cost: 1, input: 0, output: 100, cacheRead: 0, cacheWrite: 0 }],
      week: [
        { model: 'claude-opus-5-5', cost: 1, input: 0, output: 300, cacheRead: 0, cacheWrite: 0 },
        { model: 'claude-sonnet-5-5', cost: 1, input: 0, output: 100, cacheRead: 0, cacheWrite: 0 },
      ],
    });
    render(<UsageDialog onClose={() => {}} />);
    expect(await screen.findByText('claude-opus-5-5')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(call).toHaveBeenCalledWith('usage.summary', {});
  });
});

describe('picture lightbox', () => {
  it('switches zoom and closes on Escape', () => {
    const onClose = vi.fn();
    render(<ImageLightbox url="blob:x" name="shot.png" taskId="t" imageId="i" onClose={onClose} />);
    fireEvent.click(screen.getByText('Actual size'));
    expect(screen.getByText('Fit')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('fits pictures within the longest edge, keeping the aspect ratio', () => {
    expect(fitWithin(3000, 1500, 1568)).toEqual([1568, 784]);
    expect(fitWithin(800, 600, 1568)).toEqual([800, 600]);
    expect(fitWithin(10000, 1, 100)).toEqual([100, 1]);
  });
});

describe('composer drafts', () => {
  const props = (draftKey: string, onSubmit = vi.fn(async () => true)) => ({
    mode: 'ask' as const,
    onModeChange: vi.fn(),
    model: null,
    provider: 'anthropic' as const,
    models: [],
    onModelChange: vi.fn(),
    onManageModels: vi.fn(),
    account: null,
    profile: null,
    worktree: null,
    saved: null,
    tuning: null,
    context: null,
    onCompact: null,
    canQueue: false,
    draftKey,
    lastSent: draftKey === 'a' ? 'fix the login bug' : null,
    running: false,
    blocked: false,
    placeholder: 'Message',
    hint: '',
    onSubmit,
    onStop: vi.fn(),
  });
  const box = () => screen.getByPlaceholderText('Message') as HTMLTextAreaElement;

  beforeEach(() => localStorage.clear());

  it('keeps unsent text per task, even across a restart', () => {
    const { rerender, unmount } = render(<Composer {...props('a')} />);
    fireEvent.change(box(), { target: { value: 'half a thought' } });
    rerender(<Composer {...props('b')} />);
    expect(box().value).toBe('');
    fireEvent.change(box(), { target: { value: 'other task' } });
    rerender(<Composer {...props('a')} />);
    expect(box().value).toBe('half a thought');
    unmount();
    render(<Composer {...props('b')} />);
    expect(box().value).toBe('other task');
  });

  it('Up in an empty box brings back the last message, and sending clears the draft', async () => {
    const onSubmit = vi.fn(async () => true);
    render(<Composer {...props('a', onSubmit)} />);
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(box().value).toBe('fix the login bug');
    fireEvent.keyDown(box(), { key: 'ArrowUp' }); // not empty now: the caret just moves
    expect(box().value).toBe('fix the login bug');
    await act(async () => void fireEvent.keyDown(box(), { key: 'Enter' }));
    expect(onSubmit).toHaveBeenCalledWith('fix the login bug', []);
    expect(box().value).toBe('');
    expect(localStorage.getItem('void.drafts')).toBe('{}');
  });
});
