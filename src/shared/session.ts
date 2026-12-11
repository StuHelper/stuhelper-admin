import { createSdkClient, type SdkClient } from '@stuhelper/sdk/domains/client';
import { createStorageDomain, type CustodyClient } from '@stuhelper/sdk/domains/storage';
import type { components } from '@stuhelper/sdk/generated/session';

import { computed, getCurrentScope, inject, type InjectionKey, onScopeDispose, readonly, ref, shallowRef, watch } from 'vue';

import { sessionSchemas } from '#/shared/api/schemas/session';
import { ApiError } from './api/errors';
import { createScopedBrowserTransport, Http } from './api/http';
import { parseSchema } from './api/validate';
import { imageFetchKey, useHostFetch } from './api/transport';
import { isSchoolScopedContextKey, queryScopeKey } from './scope-key';

export type Session = components['schemas']['Session'];
export type Profile = components['schemas']['Profile'];
export type ProfileUpdate = components['schemas']['ProfileUpdate'];
export type SessionState = 'error' | 'guest' | 'loading' | 'member';

const schemas = sessionSchemas;
const validateSession = parseSchema<Session>(schemas, 'Session');
export const parseProfile = parseSchema<Profile>(schemas, 'Profile');

function parseSession(value: unknown) {
  // A provider on the previous contract omitted the flag on full sessions.
  // The full schema still validates every field in that response.
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !('consent_required' in value)
  ) {
    return validateSession({ ...value, consent_required: false });
  }
  return validateSession(value);
}

/**
 * The signed-in application session. Business pages read login state from here
 * for presentation only; every permission is still decided by the server.
 */
export function createSessionStore(fetcher: typeof fetch) {
  const state = ref<SessionState>('loading');
  const unavailable = ref(false);
  const authenticatedSession = shallowRef<null | Session>(null);
  const session = computed(() => {
    const snapshot = authenticatedSession.value;
    return snapshot?.consent_required === false ? snapshot : null;
  });
  const http = new Http(fetcher);
  let pending: Promise<void> | undefined;
  let retryAt = 0;
  let failures = 0;
  let generation = 0;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelWait: (() => void) | undefined;

  async function load() {
    const current = generation;
    const wait = retryAt - Date.now();
    if (wait > 0) {
      await new Promise<void>((resolve) => {
        cancelWait = () => {
          if (waitTimer !== undefined) {
            clearTimeout(waitTimer);
            waitTimer = undefined;
          }
          cancelWait = undefined;
          resolve();
        };
        waitTimer = setTimeout(() => {
          waitTimer = undefined;
          cancelWait = undefined;
          resolve();
        }, wait);
      });
    }
    if (current !== generation) return;
    try {
      const value = await http.json('/api/v1/auth/session', parseSession, {
        timeout: 10_000,
      });
      if (current !== generation) return;
      const prev = authenticatedSession.value;
      const prevId = prev && !prev.consent_required ? prev.profile.id : undefined;
      const nextId = !value.consent_required ? value.profile.id : undefined;
      const prevAdmin = prev && !prev.consent_required ? prev.administrator : false;
      const nextAdmin = !value.consent_required ? value.administrator : false;
      const identityChanged =
        !prev ||
        prevId !== nextId ||
        prev.consent_required !== value.consent_required ||
        prevAdmin !== nextAdmin;
      authenticatedSession.value = value;
      state.value = 'member';
      unavailable.value = false;
      failures = 0;
      retryAt = 0;
      if (identityChanged) generation++;
    } catch (error) {
      if (current !== generation) return;
      if (error instanceof ApiError && error.denied) {
        const hadSession = authenticatedSession.value !== null || state.value !== 'guest';
        authenticatedSession.value = null;
        state.value = 'guest';
        unavailable.value = false;
        failures = 0;
        retryAt = 0;
        if (hadSession) generation++;
      } else {
        // Keep mounted forms and their valid input during a temporary outage.
        // Every business action is still authorized independently by the server.
        unavailable.value = true;
        state.value = authenticatedSession.value ? 'member' : 'error';
        if (
          error instanceof ApiError &&
          (error.status === 502 ||
            error.status === 503 ||
            error.status === 504 ||
            error.code === 'network' ||
            error.code === 'timeout')
        ) {
          failures = Math.min(failures + 1, 4);
          retryAt = Date.now() + Math.min(1000 * 2 ** (failures - 1), 8000);
        }
      }
    }
  }

  function reload() {
    if (!pending) {
      const run = load().finally(() => {
        if (pending === run) pending = undefined;
      });
      pending = run;
    }
    return pending;
  }

  /** A business API rejected the account; confirm whether the session ended. */
  function revalidate(serviceUnavailable = false) {
    if (
      state.value === 'member' &&
      (!serviceUnavailable || !unavailable.value)
    ) {
      void reload();
    }
  }

  function invalidate() {
    generation++;
    cancelWait?.();
    pending = undefined;
    authenticatedSession.value = null;
    state.value = 'guest';
    unavailable.value = false;
    failures = 0;
    retryAt = 0;
  }

  function signIn() {
    const target = window.location.href.split('#')[0] ?? window.location.origin;
    window.location.assign(
      `/api/v1/auth/login?return_to=${encodeURIComponent(target)}`,
    );
  }

  /** End this application's session on this device or on all devices. */
  async function signOut(all: boolean) {
    try {
      await http.send(`/api/v1/auth/${all ? 'logout-all' : 'logout'}`, {
        method: 'POST',
        timeout: 10_000,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    invalidate();
    window.location.assign(import.meta.env.BASE_URL || '/');
  }

  async function currentProfile(signal?: AbortSignal) {
    return http.json('/api/v1/profiles/me', parseProfile, { signal });
  }

  async function saveProfile(profile: ProfileUpdate, key: string) {
    try {
      const saved = await http.json('/api/v1/profiles/me', parseProfile, {
        method: 'PUT',
        body: profile,
        key,
        timeout: 10_000,
      });
      const current = session.value;
      if (current) authenticatedSession.value = { ...current, profile: saved };
      return saved;
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 409 || error.code === 'conflict')
      ) {
        let updatedFromBody = false;
        if (
          typeof error.detail === 'object' &&
          error.detail !== null &&
          'current' in error.detail
        ) {
          try {
            const current = parseProfile(error.detail.current);
            if (session.value) {
              authenticatedSession.value = { ...session.value, profile: current };
              updatedFromBody = true;
            }
          } catch {
            // Fall back to reloading the session snapshot.
          }
        }
        if (!updatedFromBody) {
          await reload();
        }
      }
      throw error;
    }
  }

  return {
    unavailable: readonly(unavailable),
    state: readonly(state),
    authenticatedSession: readonly(authenticatedSession),
    session: readonly(session),
    epoch: () => generation,
    reload,
    revalidate,
    invalidate,
    signIn,
    signOut,
    currentProfile,
    saveProfile,
  };
}

export type SessionStore = ReturnType<typeof createSessionStore>;
export const sessionKey: InjectionKey<SessionStore> = Symbol('session');

export function useSession(): SessionStore {
  const store = inject(sessionKey);
  if (!store) throw new Error('Session store is not installed');
  return store;
}

export const sdkKey: InjectionKey<SdkClient> = Symbol('sdkClient');

/** Admin custody resume writes enforce a 70s AbortSignal ceiling; keep SDK transport above it. */
const custodyWriteTimeoutCeilingMs = 80_000;

export function createAdminSdkClient(
  fetcher: typeof fetch,
  options: {
    onUnavailable?: () => void;
    onDenied?: (status: number) => void;
    getScopeKey?: () => string;
  } = {},
): SdkClient {
  return createSdkClient({
    transport: createScopedBrowserTransport(fetcher, options.getScopeKey),
    client: 'admin',
    onUnavailable: options.onUnavailable,
    onDenied: options.onDenied,
  });
}

export function createAdminCustodyClient(
  fetcher: typeof fetch,
  options: {
    onUnavailable?: () => void;
    onDenied?: (status: number) => void;
    getScopeKey?: () => string;
  } = {},
): CustodyClient {
  return createStorageDomain({
    transport: createScopedBrowserTransport(fetcher, options.getScopeKey),
    client: 'admin',
    timeoutMs: custodyWriteTimeoutCeilingMs,
    onUnavailable: options.onUnavailable,
    onDenied: options.onDenied,
  }).custody;
}

function resolveRequestScopeKey(
  session: SessionStore | undefined,
  schoolScoped?: boolean,
  scopeSource?: () => string | null | undefined,
): (() => string) | undefined {
  const queryScope = inject(queryScopeKey, undefined);
  const inSchoolContext = schoolScoped ?? inject(isSchoolScopedContextKey, false);
  if (!session && !queryScope && !scopeSource) return undefined;
  let localGen = 0;
  if (getCurrentScope()) {
    const readScope = scopeSource ?? (queryScope ? () => queryScope.value.schoolId : undefined);
    if (inSchoolContext && readScope) {
      watch(
        readScope,
        (next, prev) => {
          if (next !== prev) localGen++;
        },
        { flush: 'sync' },
      );
    }
    onScopeDispose(() => {
      localGen++;
    });
  }
  return () => `${session ? session.epoch() : 0}:${localGen}`;
}

export function useSdk(options?: {
  schoolScoped?: boolean;
  scopeSource?: () => string | null | undefined;
}): SdkClient {
  if (options?.schoolScoped === undefined && !options?.scopeSource) {
    const provided = inject(sdkKey, undefined);
    if (provided) return provided;
  }
  const host = useHostFetch();
  const session = inject(sessionKey, undefined);
  return createAdminSdkClient(host, {
    getScopeKey: resolveRequestScopeKey(session, options?.schoolScoped, options?.scopeSource),
    onDenied: (status) =>
      status === 401 ? session?.invalidate() : session?.revalidate(),
    onUnavailable: () => session?.revalidate(true),
  });
}

export function useCustodyClient(): CustodyClient {
  const host = useHostFetch();
  const session = inject(sessionKey, undefined);
  return createAdminCustodyClient(host, {
    getScopeKey: resolveRequestScopeKey(session),
    onDenied: (status) =>
      status === 401 ? session?.invalidate() : session?.revalidate(),
    onUnavailable: () => session?.revalidate(true),
  });
}

/** An HTTP client on the host transport with epoch + optional school-scoped denial protection. */
export function useHttp(
  media = false,
  options?: { schoolScoped?: boolean; scopeSource?: () => string | null | undefined },
) {
  const host = useHostFetch();
  const fetcher = media ? inject(imageFetchKey, host) : host;
  const session = inject(sessionKey, undefined);
  return new Http(fetcher, {
    getScopeKey: resolveRequestScopeKey(session, options?.schoolScoped, options?.scopeSource),
    onDenied: (status) =>
      status === 401 ? session?.invalidate() : session?.revalidate(),
    onUnavailable: () => session?.revalidate(true),
  });
}
