import { ref, watch } from 'vue';
import { useMutation } from '#/shared/composables/async';
import { useQueryScope } from '#/shared/query';

export function useVerificationWrite(locked: () => boolean, clearSensitive: () => void) {
  const scope = useQueryScope();
  const error = ref('');
  const notice = ref('');
  const write = useMutation({
    schoolScoped: true,
    onDenied: cause => {
      clearSensitive();
      error.value = cause.code;
    },
  });
  let pendingApply: ((result: unknown) => Promise<void> | void) | undefined;

  watch([() => scope.value.principalId, () => scope.value.schoolId], () => {
    pendingApply = undefined;
    error.value = '';
    notice.value = '';
  }, { flush: 'sync' });

  async function settle(request: Promise<unknown>) {
    const apply = pendingApply;
    const result = await request;
    if (!apply || pendingApply !== apply || write.uncertain.value) return;
    pendingApply = undefined;
    if (result !== undefined) await apply(result);
    else if (error.value) write.dismiss();
  }

  async function runWrite<B, R>(
    signature: string,
    body: B,
    send: (frozen: B, key: string) => Promise<R>,
    apply: (result: R) => Promise<void> | void,
  ) {
    if (locked()) return;
    error.value = '';
    notice.value = '';
    pendingApply = result => apply(result as R);
    await settle(write.run(signature, body, send));
  }

  async function retryWrite() {
    if (!write.busy.value && write.uncertain.value) await settle(write.retry());
  }

  return { write, runWrite, retryWrite, error, notice };
}
