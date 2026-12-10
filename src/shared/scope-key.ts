import type { QueryScope } from '@stuhelper/sdk/query-keys';
import type { ComputedRef, InjectionKey } from 'vue';

/** Shared injection key for the active `(actorPrincipalId, effectiveSchoolId)` query scope. */
export const queryScopeKey: InjectionKey<ComputedRef<QueryScope>> = Symbol('adminQueryScope');

/** Provided as `true` inside `<ScopedCampusContext>` so school-scoped transports isolate school switches while platform-wide views only isolate account epoch & unmount. */
export const isSchoolScopedContextKey: InjectionKey<boolean> = Symbol('adminIsSchoolScopedContext');
