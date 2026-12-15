import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type QueryClient, type QueryKey, useMutation as useTanstackMutation } from '@tanstack/vue-query';
import { computed, type ComputedRef, onScopeDispose, type Ref, shallowRef, watch } from 'vue';

import { ApiError, errorCode } from '../api/errors';
import { Mutation, type MutationOptions } from '../api/mutation';
import { useQueryScope } from '../query';
import { type AsyncOptions, isDeniedError, resolveQueryClient } from './request';

export interface ActionState {
  busy: Readonly<Ref<boolean>>;
  error: Readonly<Ref<string>>;
  uncertain: Readonly<Ref<boolean>>;
}

export interface ScopedMutationOptions extends AsyncOptions, MutationOptions {
  /** Query keys to invalidate after a successful mutation, evaluated against the originating scope. */
  invalidateKeys?: (scope: QueryScope) => QueryKey[];
  /** Optional success hook evaluated with the originating scope. */
  onSuccess?: (scope: QueryScope) => void;
  /** Explicit QueryClient (primarily for isolated unit tests). */
  queryClient?: QueryClient;
  /** Explicit reactive scope (primarily for isolated unit tests). */
  scope?: ComputedRef<QueryScope>;
  /**
   * When true, changing `schoolId` without unmounting also invalidates in-flight/uncertain state.
   * Defaults to `false` so platform-wide mutations (e.g. billing refunds) retain their uncertain
   * idempotency lock if the header school filter changes; school-scoped workbenches unmount via
   * `<ScopedCampusContext :key="school">` and cancel through `onScopeDispose`.
   */
  schoolScoped?: boolean;
}

interface WriteOrigin {
  scope: QueryScope;
  onSuccess?: (scope: QueryScope) => void;
}

/** The SDK owns the frozen payload, idempotency key and replay eligibility. */
export function useScopedMutation(options: ScopedMutationOptions = {}) {
  const queryClient = resolveQueryClient(options.queryClient);
  const scope = options.scope ?? useQueryScope();
  const pending = shallowRef<WriteOrigin>();
  let mutation: Mutation | undefined = new Mutation(options);

  const runner = useTanstackMutation<void, unknown, { execute?: () => Promise<void> }>({
    mutationFn: async call => {
      // Keep request bodies and receipts out of the mutation cache.
      const execute = call.execute;
      call.execute = undefined;
      await execute?.();
    },
    retry: false,
    gcTime: 0,
    networkMode: 'always',
  }, queryClient);
  const error = computed(() => runner.error.value ? errorCode(runner.error.value) : '');

  function detach(next?: Mutation) {
    mutation = next;
    pending.value = undefined;
    runner.reset();
  }

  // A new SDK instance also isolates late completions after A -> B -> A.
  watch(
    [() => scope.value.principalId, () => options.schoolScoped && scope.value.schoolId],
    () => detach(new Mutation(options)),
    { flush: 'sync' },
  );
  onScopeDispose(() => detach());

  async function settle<R>(work: (active: Mutation) => Promise<R>, onSuccess?: WriteOrigin['onSuccess']) {
    const active = mutation;
    if (!active || runner.isPending.value || error.value === 'write_response_unrecognized') return;
    const origin = pending.value ?? { scope: { ...scope.value }, onSuccess };
    let result: R | undefined;
    const execute = async () => {
      if (active !== mutation) throw new ApiError('cancelled');
      try {
        result = await work(active);
      } catch (failure) {
        if (active === mutation) {
          pending.value = active.uncertain ? origin : undefined;
          if (isDeniedError(failure)) options.onDenied?.(failure);
        }
        throw failure;
      }
      if (active === mutation) {
        pending.value = undefined;
        origin.onSuccess?.(origin.scope);
        options.onSuccess?.(origin.scope);
      }
      for (const queryKey of options.invalidateKeys?.(origin.scope) ?? []) {
        void queryClient.invalidateQueries({ queryKey });
      }
    };

    try {
      await runner.mutateAsync({ execute });
      if (active === mutation) return result;
    } catch {
      // The observer exposes the failure until dismissal or the next attempt.
    }
  }

  return {
    busy: runner.isPending,
    error,
    uncertain: computed(() => !!pending.value),
    run: <B, R>(
      signature: string,
      body: B,
      send: (body: B, key: string) => Promise<R>,
      runOptions?: Pick<WriteOrigin, 'onSuccess'>,
    ) => settle(m => m.run(signature, body, send), runOptions?.onSuccess),
    retry: async () => pending.value ? settle(m => m.retry()) : undefined,
    dismiss: () => {
      if (!runner.isPending.value && !pending.value) runner.reset();
    },
  };
}

export { useScopedMutation as useMutation };
