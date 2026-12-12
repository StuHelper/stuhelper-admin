import type { Task } from './api';

import { createApp, h, shallowRef } from 'vue';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ApiError } from '#/shared/api/errors';

import { useTaskPoll } from './useTaskPoll';

const decided: Task = {
  id: 'task',
  school_id: 'school',
  content_kind: 'review',
  submission: { object_id: 'entry', kind: 'review', reason: '', evidence: [] },
  object_revision: 1,
  revision: 2,
  state: 'decided',
  created_at: '2026-12-02T00:00:00Z',
  updated_at: '2026-12-02T00:00:00Z',
};

let unmount: (() => void) | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  unmount?.();
  vi.useRealTimers();
});

function mount(fetchTask: (id: string, signal: AbortSignal) => Promise<Task>) {
  const task = shallowRef<Task>();
  task.value = decided;
  const onSettled = vi.fn();
  const onDenied = vi.fn(() => { task.value = undefined; });
  let poller!: ReturnType<typeof useTaskPoll>;
  const app = createApp({
    setup() {
      poller = useTaskPoll({ fetchTask, task, onSettled, onDenied, isPaused: () => false });
      return () => h('div');
    },
  });
  app.mount(document.createElement('div'));
  unmount = () => app.unmount();
  return { task, onSettled, onDenied, poller };
}

it('retries one temporary read failure and renders the actual delivery state', async () => {
  const applied: Task = { ...decided, state: 'applied', revision: 3 };
  const fetch = vi.fn().mockRejectedValueOnce(new ApiError('unavailable', false, 503))
    .mockResolvedValueOnce(applied);
  const { task, onSettled } = mount(fetch);
  await vi.advanceTimersByTimeAsync(6000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(task.value).toEqual(applied);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(applied);
});

it('stops on explicit denial and clears the task through the view', async () => {
  const fetch = vi.fn().mockRejectedValue(new ApiError('forbidden', false, 403));
  const { task, onDenied } = mount(fetch);
  await vi.advanceTimersByTimeAsync(9000);
  expect(task.value).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(onDenied).toHaveBeenCalledTimes(1);
});

it('stops at the read budget and lets the operator check the result again', async () => {
  const fetch = vi.fn().mockRejectedValue(new ApiError('unavailable', false, 503));
  const { task, poller } = mount(fetch);
  await vi.advanceTimersByTimeAsync(63_000);
  expect(fetch).toHaveBeenCalledTimes(20);
  expect(task.value?.state).toBe('decided');
  expect(poller.needsRefresh.value).toBe(true);
  fetch.mockResolvedValueOnce({ ...decided, state: 'applied', revision: 3 });
  await poller.refresh();
  expect(task.value?.state).toBe('applied');
  expect(poller.needsRefresh.value).toBe(false);
});
