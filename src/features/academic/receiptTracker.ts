import { onBeforeUnmount, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError } from '#/shared/api/errors';
import { useAcademicAdmin, type Task } from './api';

export function useReceiptTracker(lastResult: Ref<string>, refreshQueue: () => Promise<void>) {
  const { t } = useI18n();
  const api = useAcademicAdmin();
  const pendingReceipts = new Map<string, { controller: AbortController; timer?: ReturnType<typeof setTimeout> }>();

  function stopReceiptPoll(taskId: string) {
    const entry = pendingReceipts.get(taskId);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.controller.abort();
    pendingReceipts.delete(taskId);
  }

  function trackPendingReceipt(task: Task) {
    stopReceiptPoll(task.id);
    const controller = new AbortController();
    const state = { controller, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    pendingReceipts.set(task.id, state);
    let attempts = 0;
    const poll = () => {
      state.timer = setTimeout(async () => {
        attempts += 1;
        try {
          const latest = await api.task(task.id, controller.signal);
          if (controller.signal.aborted) return;
          if (latest.state !== 'decided') {
            lastResult.value = `${t(`page.moderation.taskKind.${latest.submission.kind}`)} · ${t(`page.moderation.taskState.${latest.state}`)}`;
            stopReceiptPoll(task.id);
            void refreshQueue();
            return;
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          // Stop immediately on terminal auth/not-found failures; retry transient 5xx/network errors.
          if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
            stopReceiptPoll(task.id);
            return;
          }
        }
        if (attempts < 6 && !controller.signal.aborted) {
          poll();
        } else {
          stopReceiptPoll(task.id);
        }
      }, 2500);
    };
    poll();
  }

  onBeforeUnmount(() => {
    for (const taskId of [...pendingReceipts.keys()]) stopReceiptPoll(taskId);
  });

  return trackPendingReceipt;
}
