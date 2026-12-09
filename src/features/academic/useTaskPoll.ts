import type { Task } from './api';

import { onBeforeUnmount, onMounted, readonly, ref, type Ref } from 'vue';

import { ApiError } from '#/shared/api/errors';
import { useLatestRequest } from '#/shared/composables/async';

export interface TaskPollOptions {
  fetchTask: (id: string, signal: AbortSignal) => Promise<Task>;
  isPaused: () => boolean;
  onDenied?: (error: ApiError) => void;
  onSettled: (task: Task) => Promise<void> | void;
  task: Ref<Task | undefined>;
}

const maxPolls = 20;
const interval = 3000;

function temporaryReadFailure(error: unknown) {
  return error instanceof ApiError && (
    ['network', 'rate_limited', 'timeout', 'unavailable'].includes(error.code) ||
    (error.status !== undefined && error.status >= 500)
  );
}

/**
 * Poll a moderation task in `decided` state until the target module applies it
 * or reports a delivery failure, bounded to at most 20 attempts per decision.
 */
export function useTaskPoll(options: TaskPollOptions) {
  let polls = 0;
  let inFlight: AbortSignal | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const request = useLatestRequest();
  const needsRefresh = ref(false);

  async function poll() {
    const open = options.task.value;
    if (
      inFlight ||
      options.isPaused() ||
      open?.state !== 'decided' ||
      needsRefresh.value
    ) {
      return;
    }
    const { signal, isCurrent } = request.start();
    inFlight = signal;
    polls++;
    try {
      const current = await options.fetchTask(open.id, signal);
      if (!isCurrent() || options.task.value !== open) return;
      options.task.value = current;
      if (current.state === 'decided') {needsRefresh.value = polls === maxPolls;}
      else {await options.onSettled(current);}
    } catch (error) {
      if (!isCurrent() || options.task.value !== open) return;
      if (error instanceof ApiError && error.denied) {
        needsRefresh.value = true;
        options.onDenied?.(error);
        return;
      }
      needsRefresh.value = polls === maxPolls || !temporaryReadFailure(error);
    } finally {
      if (inFlight === signal) inFlight = undefined;
    }
  }

  function resetPolls() {
    request.clear();
    inFlight = undefined;
    needsRefresh.value = false;
    polls = 0;
  }

  onMounted(() => {
    timer = setInterval(() => void poll(), interval);
  });

  onBeforeUnmount(() => {
    clearInterval(timer);
  });

  return {
    needsRefresh: readonly(needsRefresh),
    resetPolls,
    refresh() {
      resetPolls();
      return poll();
    },
  };
}
