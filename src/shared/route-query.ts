import { useRouteQuery } from '@vueuse/router';
import { computed, getCurrentInstance, ref, type Ref } from 'vue';

function normalizeQueryString(raw: unknown, defaultValue: string): string {
  if (Array.isArray(raw)) {
    const first = raw.find((item) => typeof item === 'string');
    return first ?? defaultValue;
  }
  return typeof raw === 'string' ? raw : defaultValue;
}

/**
 * Syncs a URL `?query` parameter via `@vueuse/router` whenever Vue Router is installed,
 * normalizing bare (`null`) and repeated (`string[]`) query values to a safe string,
 * and falls back to local reactive state in isolated router-less unit tests.
 */
export function useOptionalRouteQuery(
  name: string,
  defaultValue = '',
  mode: 'push' | 'replace' = 'replace',
): Ref<string> {
  const instance = getCurrentInstance();
  if (!instance?.appContext.config.globalProperties.$router) {
    return ref(defaultValue);
  }
  try {
    const raw = useRouteQuery<string | string[] | null>(name, defaultValue, { mode });
    return computed<string>({
      get: () => normalizeQueryString(raw.value, defaultValue),
      set: (value: string) => {
        raw.value = value;
      },
    });
  } catch {
    return ref(defaultValue);
  }
}
