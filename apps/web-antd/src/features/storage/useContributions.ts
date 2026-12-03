import { inject, onMounted, onScopeDispose, readonly, shallowRef } from 'vue';

import {
  contributionAPI,
  ContributionError,
  type Operation,
  type Page,
} from '#/api/contribution';
import { useHostFetch } from '#/shared/api/transport';
import { useLatestRequest } from '#/shared/composables/async';
import { sessionKey } from '#/shared/session';

type Retry = Extract<Operation, { kind: 'retry' }>;

export function useContributions(
  api: Pick<ReturnType<typeof contributionAPI>, 'execute' | 'list'> = contributionAPI(useHostFetch()),
) {
  const session = inject(sessionKey, undefined);
  const read = useLatestRequest();
  const write = useLatestRequest();
  const data = shallowRef<null | Page>(null);
  const pending = shallowRef<null | Retry>(null);
  const error = shallowRef<ContributionError['code'] | null>(null);
  const completed = shallowRef(false);
  const loading = shallowRef(false);
  const sending = shallowRef(false);
  const uncertain = shallowRef(false);
  let cursor = '';

  async function reload(after = cursor) {
    if (pending.value || sending.value) return;
    const request = read.start();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    loading.value = true;
    data.value = null;
    error.value = null;
    try {
      const page = await api.list(signal, after, true);
      signal.throwIfAborted();
      if (!request.isCurrent()) return;
      data.value = page;
      cursor = after;
    } catch (error_) {
      if (!request.isCurrent()) return;
      error.value = error_ instanceof ContributionError ? error_.code : 'network';
      if (error.value === 'unauthenticated') session?.invalidate();
    } finally {
      if (request.isCurrent()) loading.value = false;
    }
  }

  function prepare(id: string, revision: number) {
    if (!data.value || pending.value || loading.value) return;
    pending.value = { kind: 'retry', id, body: { revision }, key: crypto.randomUUID() };
    completed.value = false;
    error.value = null;
  }

  function cancel() {
    if (!sending.value && !uncertain.value) pending.value = null;
  }

  async function submit() {
    const operation = pending.value;
    if (!operation || sending.value) return;
    const request = write.start();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    sending.value = true;
    error.value = null;
    try {
      await api.execute(operation, signal);
      signal.throwIfAborted();
      if (!request.isCurrent()) return;
      pending.value = null;
      uncertain.value = false;
      completed.value = true;
    } catch (error_) {
      if (!request.isCurrent()) return;
      const failure = error_ instanceof ContributionError ? error_ : new ContributionError('network', true);
      error.value = failure.code;
      uncertain.value = failure.uncertain;
      if (!failure.uncertain) pending.value = null;
      if (failure.code === 'unauthenticated' || failure.code === 'forbidden') {
        read.clear();
        data.value = null;
      }
      if (failure.code === 'unauthenticated') session?.invalidate();
    } finally {
      if (request.isCurrent()) sending.value = false;
    }
    if (completed.value) await reload('');
  }

  onMounted(() => reload());
  onScopeDispose(() => {
    data.value = null;
    pending.value = null;
  });

  return {
    data: readonly(data), loading: readonly(loading), sending: readonly(sending),
    error: readonly(error), pending: readonly(pending), uncertain: readonly(uncertain),
    completed: readonly(completed), reload, prepare, cancel, submit,
    next: () => reload(data.value?.next_cursor), first: () => reload(''),
  };
}
