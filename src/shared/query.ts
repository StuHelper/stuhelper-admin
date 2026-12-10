import {
  createCatalogObjectBatcher,
  createPublicProfileBatcher,
  createReviewSummaryBatcher,
  type CatalogBatchObject,
  type PublicProfileBatchSummary,
  type ReviewBatchSummary,
} from '@stuhelper/sdk/batch';
import type { SdkClient } from '@stuhelper/sdk/domains/client';
import {
  clearScopeQueries,
  queryKeys,
  resetAccountCache,
  staleTimes,
  type QueryScope,
} from '@stuhelper/sdk/query-keys';
import * as v from 'valibot';
import { computed, getCurrentInstance, inject, type ComputedRef, type InjectionKey } from 'vue';
import { useRoute } from 'vue-router';

import { ApiError } from './api/errors';
import { queryScopeKey } from './scope-key';
import { sessionKey, type SessionStore, useSdk } from './session';

export { clearScopeQueries, queryKeys, queryScopeKey, resetAccountCache, staleTimes, type QueryScope };

export function formatScopeKey(scope: QueryScope): string {
  return `${scope.principalId ?? 'anon'}::${scope.schoolId ?? 'none'}`;
}

/** Reactive (actorPrincipalId, effectiveSchoolId) scope used as the top-level tuple of every Admin QueryKey. */
export function useQueryScope(): ComputedRef<QueryScope> {
  const hasInstance = Boolean(getCurrentInstance());
  if (hasInstance) {
    const provided = inject(queryScopeKey, undefined);
    if (provided) return provided;
  }
  let session: SessionStore | undefined;
  if (hasInstance) {
    try {
      session = inject(sessionKey, undefined);
    } catch {
      // Isolated unit test mocked #/shared/session without sessionKey.
    }
  }
  let route: ReturnType<typeof useRoute> | undefined;
  if (hasInstance) {
    try {
      route = useRoute();
    } catch {
      route = undefined;
    }
  }
  return computed<QueryScope>(() => {
    const rawSchool = route?.query.school;
    const schoolId = typeof rawSchool === 'string' && rawSchool.trim() ? rawSchool.trim() : null;
    return {
      principalId: session?.session.value?.profile.id ?? null,
      schoolId,
    };
  });
}

function parseOrThrow<T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>, value: unknown): T {
  const parsed = v.safeParse(schema, value);
  if (!parsed.success) throw new ApiError('incompatible');
  return parsed.output as T;
}

const catalogLookupSchema = v.looseObject({
  items: v.array(
    v.looseObject({
      id: v.string(),
      kind: v.string(),
      name: v.string(),
    }),
  ),
  missing_ids: v.optional(v.array(v.string())),
});

const reviewSummariesSchema = v.looseObject({
  items: v.array(
    v.looseObject({
      target_id: v.string(),
      kind: v.picklist(['course', 'teacher']),
      review_count: v.number(),
      recommendation: v.string(),
      dimensions: v.array(v.unknown()),
    }),
  ),
});

const profileLookupSchema = v.looseObject({
  items: v.array(
    v.looseObject({
      id: v.string(),
    }),
  ),
  missing_ids: v.optional(v.array(v.string())),
});

interface ScopedBatchPool {
  controller: AbortController;
  catalog: ReturnType<typeof createCatalogObjectBatcher>;
  profiles: ReturnType<typeof createPublicProfileBatcher>;
  courseReviews: ReturnType<typeof createReviewSummaryBatcher>;
  teacherReviews: ReturnType<typeof createReviewSummaryBatcher>;
}

function combineSignals(a: AbortSignal, b?: AbortSignal): AbortSignal {
  if (!b) return a;
  return AbortSignal.any([a, b]);
}

export interface AdminBatchers {
  catalogObjects: { fetch: (id: string) => Promise<CatalogBatchObject | null> };
  publicProfiles: { fetch: (id: string) => Promise<PublicProfileBatchSummary | null> };
  courseSummaries: { fetch: (id: string) => Promise<ReviewBatchSummary | null> };
  teacherSummaries: { fetch: (id: string) => Promise<ReviewBatchSummary | null> };
  /** Return a facade pinned to the caller's effective `(principalId, schoolId)` scope. */
  forScope: (getScope: () => QueryScope) => AdminBatchers;
  reset: () => void;
}

/**
 * Scope-isolated @yornaath/batshit micro-batchers bound to the Admin SDK client.
 * Pools are partitioned by the caller's effective `(principalId, schoolId)` scope (including
 * `ScopedCampusContext` overrides) so two effective schools can never coalesce IDs into one request.
 */
export function createAdminBatchers(
  getSdk: () => SdkClient,
  defaultGetScope: () => QueryScope = () => ({ principalId: null, schoolId: null }),
): AdminBatchers {
  const pools = new Map<string, ScopedBatchPool>();

  function getPool(getScope: () => QueryScope): ScopedBatchPool {
    const key = formatScopeKey(getScope());
    const existing = pools.get(key);
    if (existing && !existing.controller.signal.aborted) return existing;

    const sdk = getSdk();
    const controller = new AbortController();
    const pool: ScopedBatchPool = {
      controller,
      catalog: createCatalogObjectBatcher(async (ids, signal) => {
        const data = await sdk.call(
          sdk.catalog.client.GET('/api/v1/catalog/objects/lookup', {
            params: { query: { ids: ids.join(',') } },
            signal: combineSignals(controller.signal, signal),
          }),
        );
        return parseOrThrow<{ items: CatalogBatchObject[]; missing_ids?: string[] }>(
          catalogLookupSchema,
          data,
        );
      }),
      profiles: createPublicProfileBatcher(async (ids, signal) => {
        const data = await sdk.call(
          sdk.profiles.client.GET('/api/v1/profiles/lookup', {
            params: { query: { ids: ids.join(',') } },
            signal: combineSignals(controller.signal, signal),
          }),
        );
        return parseOrThrow<{ items: PublicProfileBatchSummary[]; missing_ids?: string[] }>(
          profileLookupSchema,
          data,
        );
      }),
      courseReviews: createReviewSummaryBatcher(async (ids, signal) => {
        const data = await sdk.call(
          sdk.reviews.client.GET('/api/v1/reviews/summaries', {
            params: { query: { kind: 'course', ids: ids.join(',') } },
            signal: combineSignals(controller.signal, signal),
          }),
        );
        return parseOrThrow<{ items: ReviewBatchSummary[] }>(reviewSummariesSchema, data);
      }),
      teacherReviews: createReviewSummaryBatcher(async (ids, signal) => {
        const data = await sdk.call(
          sdk.reviews.client.GET('/api/v1/reviews/summaries', {
            params: { query: { kind: 'teacher', ids: ids.join(',') } },
            signal: combineSignals(controller.signal, signal),
          }),
        );
        return parseOrThrow<{ items: ReviewBatchSummary[] }>(reviewSummariesSchema, data);
      }),
    };
    pools.set(key, pool);
    return pool;
  }

  function reset() {
    for (const pool of pools.values()) {
      pool.controller.abort();
    }
    pools.clear();
  }

  function bindScope(getScope: () => QueryScope): AdminBatchers {
    return {
      catalogObjects: {
        fetch: (id) => getPool(getScope).catalog.fetch(id),
      },
      publicProfiles: {
        fetch: (id) => getPool(getScope).profiles.fetch(id),
      },
      courseSummaries: {
        fetch: (id) => getPool(getScope).courseReviews.fetch(id),
      },
      teacherSummaries: {
        fetch: (id) => getPool(getScope).teacherReviews.fetch(id),
      },
      forScope: (overrideScope) => bindScope(overrideScope),
      reset,
    };
  }

  return bindScope(defaultGetScope);
}

export const batchersKey: InjectionKey<AdminBatchers> = Symbol('adminBatchers');

export function useBatchers(): AdminBatchers {
  const scope = useQueryScope();
  const provided = getCurrentInstance() ? inject(batchersKey, undefined) : undefined;
  if (provided) return provided.forScope(() => scope.value);
  const sdk = useSdk();
  return createAdminBatchers(() => sdk, () => scope.value);
}
