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

/**
 * Syncs a constrained enum URL `?query` parameter via `@vueuse/router`, rejecting unknown values
 * back to `defaultValue` so tampered or stale links never feed invalid filters into UI or APIs.
 */
export function useEnumRouteQuery<T extends string>(
  name: string,
  allowed: readonly T[],
  defaultValue: T,
  mode: 'push' | 'replace' = 'replace',
): Ref<T> {
  const raw = useOptionalRouteQuery(name, defaultValue, mode);
  const valid = new Set<string>(allowed);
  return computed<T>({
    get: () => (valid.has(raw.value) ? (raw.value as T) : defaultValue),
    set: (value: T) => {
      raw.value = valid.has(value) ? value : defaultValue;
    },
  });
}

/** Syncs a boolean URL `?query` flag (`'1'` / `'true'`) via `@vueuse/router`. */
export function useBooleanRouteQuery(
  name: string,
  defaultValue = false,
  mode: 'push' | 'replace' = 'replace',
): Ref<boolean> {
  const raw = useOptionalRouteQuery(name, defaultValue ? '1' : '', mode);
  return computed<boolean>({
    get: () => raw.value === '1' || raw.value === 'true',
    set: (value: boolean) => {
      raw.value = value ? '1' : '';
    },
  });
}
