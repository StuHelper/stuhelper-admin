import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type QueryClient, type QueryKey, useMutation as useTanstackMutation } from '@tanstack/vue-query';
import { computed, type ComputedRef, onScopeDispose, readonly, ref, type Ref, watch } from 'vue';

import { ApiError, errorCode } from '../api/errors';
import { Mutation, type MutationOptions } from '../api/mutation';
import { formatScopeKey, useQueryScope } from '../query';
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

/**
 * TanStack Vue Query backed idempotent mutation lock with per-call isolation, same-signature
 * replay preservation, and strict `onDenied` / scope protection.
 */
export function useScopedMutation(options: ScopedMutationOptions = {}) {
  const queryClient = resolveQueryClient(options.queryClient);
  const scope = options.scope ?? useQueryScope();
  let mutation = new Mutation(options);
  const busy = ref(false);
  const error = ref('');
  const uncertain = ref(false);
  let disposed = false;
  let callSeq = 0;
  let activeCallId = 0;
  let scopeGeneration = 0;

  interface PendingCall {
    signature?: string;
    work?: () => Promise<unknown>;
    onSuccess?: (scope: QueryScope) => void;
    originScope: QueryScope;
    originGen: number;
    mutation: Mutation;
    hadUncertainBefore: boolean;
    result?: unknown;
  }
  const calls = new Map<number, PendingCall>();
  let uncertainHook:
    | {
        signature?: string;
        onSuccess?: (scope: QueryScope) => void;
        originScope: QueryScope;
        originGen: number;
      }
    | undefined;

  const activeScopeKey = computed(() =>
    options.schoolScoped ? formatScopeKey(scope.value) : (scope.value.principalId ?? 'anon'),
  );

  watch(
    activeScopeKey,
    (nextKey, prevKey) => {
      if (prevKey !== undefined && nextKey !== prevKey) {
        // Switching accounts or schools detaches any pending uncertain retry and invalidates in-flight calls (even across ABA A->B->A).
        scopeGeneration++;
        mutation = new Mutation(options);
        activeCallId = 0;
        uncertainHook = undefined;
        busy.value = false;
        uncertain.value = false;
        error.value = '';
      }
    },
    { flush: 'sync' },
  );

  const runner = useTanstackMutation<void, unknown, { callId: number; originScope: QueryScope; originGen: number }>(
    {
      mutationFn: async ({ callId }) => {
        const call = calls.get(callId);
        const fn = call?.work;
        if (call) call.work = undefined;
        if (
          !fn ||
          disposed ||
          call.originGen !== scopeGeneration ||
          call.mutation !== mutation ||
          callId !== activeCallId
        ) {
          throw new ApiError('cancelled');
        }
        call.result = await fn();
      },
      retry: false,
      gcTime: 0,
      networkMode: 'always',
      onSuccess: (_data, { callId, originScope, originGen }) => {
        const call = calls.get(callId);
        const effectiveScope = call?.originScope ?? originScope;
        const callHook = call?.onSuccess;
        if (call) call.onSuccess = undefined;
        const sameGen =
          call !== undefined &&
          call.originGen === scopeGeneration &&
          call.mutation === mutation &&
          originGen === scopeGeneration;
        if (sameGen) {
          uncertainHook = undefined;
          if (!disposed) {
            uncertain.value = mutation.uncertain;
          }
          callHook?.(effectiveScope);
          options.onSuccess?.(effectiveScope);
        }
        const keys = options.invalidateKeys?.(effectiveScope) ?? [];
        for (const queryKey of keys) {
          void queryClient.invalidateQueries({ queryKey });
        }
      },
      onError: (failure, { callId, originGen }) => {
        const call = calls.get(callId);
        const sameGen =
          call !== undefined &&
          call.originGen === scopeGeneration &&
          call.mutation === mutation &&
          originGen === scopeGeneration;
        if (!sameGen) {
          // A late failure from a prior account/school (including ABA A->B->A) must never overwrite active state or fire onDenied.
          return;
        }
        if (mutation.uncertain) {
          if (call && !call.hadUncertainBefore) {
            uncertainHook = {
              signature: call.signature,
              onSuccess: call.onSuccess,
              originScope: call.originScope,
              originGen: call.originGen,
            };
          }
        } else {
          uncertainHook = undefined;
        }
        if (!disposed) {
          error.value = errorCode(failure);
          uncertain.value = mutation.uncertain;
          if (isDeniedError(failure)) options.onDenied?.(failure);
        }
      },
    },
    queryClient,
  );

  onScopeDispose(() => {
    disposed = true;
    scopeGeneration++;
    activeCallId = 0;
    for (const call of calls.values()) {
      call.work = undefined;
      call.result = undefined;
    }
    uncertainHook = undefined;
    runner.reset();
  });

  async function settle<R>(
    work: (activeMutation: Mutation) => Promise<R>,
    callOnSuccess?: (scope: QueryScope) => void,
    replaySignature?: string,
    isExplicitRetry = false,
  ): Promise<R | undefined> {
    if (disposed || busy.value || error.value === 'write_response_unrecognized') return undefined;
    const currentScope: QueryScope = { ...scope.value };
    const currentScopeStr = options.schoolScoped
      ? formatScopeKey(currentScope)
      : (currentScope.principalId ?? 'anon');
    const hadUncertainBefore = mutation.uncertain;
    const isReplay =
      hadUncertainBefore &&
      uncertainHook !== undefined &&
      (isExplicitRetry || (replaySignature !== undefined && uncertainHook.signature === replaySignature));
    const hookScopeStr = uncertainHook
      ? (options.schoolScoped
          ? formatScopeKey(uncertainHook.originScope)
          : (uncertainHook.originScope.principalId ?? 'anon'))
      : '';
    if (
      isReplay &&
      uncertainHook &&
      (uncertainHook.originGen !== scopeGeneration || hookScopeStr !== currentScopeStr)
    ) {
      // Never replay an uncertain command across a different account, school, or generation.
      scopeGeneration++;
      mutation = new Mutation(options);
      uncertainHook = undefined;
      uncertain.value = false;
      error.value = '';
      return undefined;
    }
    if (isExplicitRetry && !mutation.uncertain) {
      return undefined;
    }
    busy.value = true;
    error.value = '';
    const originScope: QueryScope =
      isReplay && uncertainHook ? { ...uncertainHook.originScope } : currentScope;
    const originGen = scopeGeneration;
    const effectiveHook = isReplay ? uncertainHook?.onSuccess : callOnSuccess;
    const callId = ++callSeq;
    activeCallId = callId;
    const activeMutation = mutation;
    calls.set(callId, {
      signature: replaySignature,
      work: () => work(activeMutation),
      onSuccess: effectiveHook,
      originScope,
      originGen,
      mutation: activeMutation,
      hadUncertainBefore,
    });
    let output: R | undefined;
    try {
      await runner.mutateAsync({ callId, originScope, originGen });
      const finished = calls.get(callId);
      if (!disposed && originGen === scopeGeneration && mutation === activeMutation) {
        output = finished?.result as R | undefined;
      }
    } catch (failure) {
      if (!disposed && originGen === scopeGeneration && mutation === activeMutation) {
        error.value = errorCode(failure);
      }
      output = undefined;
    } finally {
      calls.delete(callId);
      if (!disposed) {
        if (originGen === scopeGeneration && mutation === activeMutation) {
          uncertain.value = mutation.uncertain;
        }
        if (activeCallId === callId) {
          activeCallId = 0;
          busy.value = false;
        }
      }
    }
    return output;
  }

  return {
    busy: readonly(busy),
    error: readonly(error),
    uncertain: readonly(uncertain),
    /** Resolves to the result, or undefined when the write failed (see `error`). */
    run: <B, R>(
      signature: string,
      body: B,
      send: (body: B, key: string) => Promise<R>,
      runOptions?: { onSuccess?: (scope: QueryScope) => void },
    ) => settle((m) => m.run(signature, body, send), runOptions?.onSuccess, signature, false),
    retry: () => settle((m) => m.retry(), undefined, undefined, true),
    dismiss: () => {
      if (!mutation.uncertain) error.value = '';
    },
  };
}

/**
 * Run user-initiated writes backed by TanStack Vue Query `useMutation` + `Idempotency-Key` retry lock.
 */
export function useMutation(options: ScopedMutationOptions = {}) {
  return useScopedMutation(options);
}
