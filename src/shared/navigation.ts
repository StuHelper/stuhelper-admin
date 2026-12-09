import type { components } from '@stuhelper/sdk/generated/session';

import { inject, type InjectionKey, ref } from 'vue';

import { sessionSchemas } from '#/shared/api/schemas/session';
import { ApiError } from './api/errors';
import { Http } from './api/http';
import { parseSchema } from './api/validate';

type NavigationSession = Pick<
  components['schemas']['FullSession'],
  'administrator' | 'event_retry_reader'
>;
type Navigation = components['schemas']['AdminNavigation'];

const parseNavigation = parseSchema<Navigation>(
  sessionSchemas,
  'AdminNavigation',
);

/** The owning API checks the current permission again on every business request. */
export function createNavigation(fetcher: typeof fetch, invalidate?: () => void) {
  const http = new Http(fetcher);
  const all = ref(false);
  const eventRetryReader = ref(false);
  const paths = ref<ReadonlySet<string>>(new Set());
  let current: AbortController | undefined;

  function canShow(path: string) {
    if (path === '/') return true;
    if (path === '/system/event-retries') return eventRetryReader.value;
    return all.value || paths.value.has(path);
  }

  async function changeSession(session: NavigationSession | null) {
    current?.abort();
    current = undefined;
    paths.value = new Set();
    eventRetryReader.value = session?.event_retry_reader === true;
    all.value = session?.administrator === true;
    // Authenticated platform administration is already resolved by the
    // server in the verified session. Scoped grants require a separate read.
    if (!session || session.administrator) return;

    const controller = new AbortController();
    current = controller;
    try {
      const result = await http.json('/api/v1/session/admin/navigation', parseNavigation, {
        signal: controller.signal,
        timeout: 5000,
      });
      if (current !== controller) return;
      all.value = result.all;
      paths.value = new Set(result.paths);
    } catch (error) {
      if (current === controller && error instanceof ApiError && error.status === 401) {
        invalidate?.();
      }
    } finally {
      if (current === controller) current = undefined;
    }
  }

  return { canShow, changeSession };
}

export const navigationKey: InjectionKey<ReturnType<typeof createNavigation>> =
  Symbol('navigation');

export function useNavigation() {
  const navigation = inject(navigationKey);
  if (!navigation) throw new Error('Navigation store is not installed');
  return navigation;
}
