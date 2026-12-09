import { inject, onMounted, onScopeDispose, readonly, shallowRef } from 'vue';

import {
  custodyAPI,
  type CustodyBinding,
  CustodyError,
  type CustodyPage,
  parseCustodyBinding,
} from '#/api/custody';
import { useHostFetch } from '#/shared/api/transport';
import { useLatestRequest } from '#/shared/composables/async';
import { sessionKey } from '#/shared/session';

export function useCustody(
  api: Pick<ReturnType<typeof custodyAPI>, 'list' | 'resume'> = custodyAPI(useHostFetch()),
) {
  const session = inject(sessionKey, undefined);
  const read = useLatestRequest();
  const write = useLatestRequest();
  const data = shallowRef<CustodyPage | null>(null);
  const recovery = shallowRef<CustodyBinding | null>(null);
  const error = shallowRef<CustodyError['code'] | null>(null);
  const loading = shallowRef(false);
  const sending = shallowRef(false);
  let cursor = '';

  function failed(failure: CustodyError) {
    error.value = failure.code;
    if (failure.code === 'unauthenticated' || failure.code === 'forbidden') {
      data.value = null;
      recovery.value = null;
    }
    if (failure.code === 'unauthenticated') session?.invalidate();
  }

  async function reload(after = cursor) {
    if (recovery.value || sending.value) return;
    const request = read.start();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    loading.value = true;
    error.value = null;
    data.value = null;
    try {
      const page = await api.list(signal, after, true);
      signal.throwIfAborted();
      if (!request.isCurrent()) return;
      data.value = page;
      cursor = after;
    } catch (error_) {
      if (request.isCurrent()) failed(error_ instanceof CustodyError ? error_ : new CustodyError('network'));
    } finally {
      if (request.isCurrent()) loading.value = false;
    }
  }

  async function submit(item: CustodyBinding) {
    if (loading.value || sending.value || !data.value) return;
    const request = write.start();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(70_000)]);
    sending.value = true;
    error.value = null;
    recovery.value = item;
    try {
      await api.resume(item, signal, true);
      signal.throwIfAborted();
      if (!request.isCurrent()) return;
      recovery.value = null;
    } catch (error_) {
      if (!request.isCurrent()) return;
      const failure = error_ instanceof CustodyError ? error_ : new CustodyError('network', true);
      failed(failure);
      if (!failure.uncertain) recovery.value = null;
    } finally {
      if (request.isCurrent()) sending.value = false;
    }
    if (!error.value) await reload();
  }

  onMounted(() => reload());
  onScopeDispose(() => {
    data.value = null;
    recovery.value = null;
  });

  return {
    data: readonly(data), loading: readonly(loading), sending: readonly(sending),
    error: readonly(error), recovery: readonly(recovery), reload,
    resume: (item: CustodyBinding) => {
      if (!recovery.value) return submit(parseCustodyBinding(item));
    },
    recover: () => {
      if (recovery.value) return submit(recovery.value);
    },
  };
}
