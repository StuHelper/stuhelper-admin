import { ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useConfirm } from '#/shared/composables/confirm';
import type { ReadRequest, ScopedInfiniteQueryResult, useTask } from '#/shared/composables/async';
import type { Application } from './api';

export function useReviewNavigation(
  applications: ScopedInfiniteQueryResult<Application>,
  visible: Ref<Application[]>,
  reviewing: Ref<Application | undefined>,
  readTask: ReturnType<typeof useTask>,
  load: (row: Application, request: ReadRequest) => Promise<void>,
  reset: () => void,
  dirty: Ref<boolean>,
  locked: Ref<boolean>,
  error: Ref<string>,
) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const autoNext = ref(true);
  function neighbour(step: number) {
    const index = visible.value.findIndex(item => item.id === reviewing.value?.id);
    return index === -1 ? undefined : visible.value[index + step];
  }
  async function moveReview(step: number) {
    const target = neighbour(step);
    if (!target || locked.value || (dirty.value && !(await confirm(t('page.common.leaveUnsaved'))))) return;
    error.value = '';
    await readTask.run(request => load(target, request));
    if (readTask.error.value) error.value = readTask.error.value;
  }
  async function finishReview(row: Application) {
    const following = neighbour(1);
    applications.items.value = applications.items.value.filter(item => item.id !== row.id);
    reset();
    if (!autoNext.value) return;
    await readTask.run(async request => {
      let next = following;
      if (!next && applications.next.value) {
        await applications.loadMore();
        if (!request.isCurrent() || applications.status.value !== 'ready') return;
        next = visible.value.find(item => item.id !== row.id && item.state === 'pending_review')
          ?? visible.value.find(item => item.id !== row.id);
      }
      if (next && request.isCurrent()) await load(next, request);
    });
    if (readTask.error.value) error.value = readTask.error.value;
  }
  return { autoNext, neighbour, moveReview, finishReview };
}
