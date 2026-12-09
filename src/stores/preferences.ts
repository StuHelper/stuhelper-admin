import { defineStore } from 'pinia';
import { computed, reactive } from 'vue';

import policy from '../../locale-policy.json';

export type SupportedLocale = keyof typeof policy.languages;
export type ThemeMode = 'dark' | 'light';

const STORAGE_PREFIX = 'stuhelper-admin:prefs:';

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_PREFIX + key, value);
  } catch {
    // Private browsing or quota errors must not block UI state.
  }
}

export function isSupportedLocale(value: string | null | undefined): value is SupportedLocale {
  return !!value && Object.hasOwn(policy.languages, value);
}

function detectInitialTheme(): ThemeMode {
  const saved = readStorage('theme');
  if (saved === 'dark' || saved === 'light') return saved;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function detectInitialLocale(): SupportedLocale {
  if (typeof window !== 'undefined') {
    const fromUrl = new URLSearchParams(window.location.search).get('lang');
    if (isSupportedLocale(fromUrl)) return fromUrl;
  }
  const saved = readStorage('locale');
  if (isSupportedLocale(saved)) return saved;
  return policy.default as SupportedLocale;
}

export const preferences = reactive({
  app: {
    name: 'stuhelper-admin',
    locale: detectInitialLocale() as SupportedLocale,
    timezone: policy.default_time_zone,
    dynamicTitle: true,
    compact: false,
  },
  theme: {
    mode: detectInitialTheme() as ThemeMode,
  },
  sidebar: {
    collapsed: readStorage('sidebar-collapsed') === '1',
  },
});

export function applyDocumentPreferences() {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const locale = preferences.app.locale;
  html.lang = locale;
  html.dir = policy.languages[locale]?.direction === 'rtl' ? 'rtl' : 'ltr';
  html.classList.toggle('dark', preferences.theme.mode === 'dark');
}

export function setThemeMode(mode: ThemeMode) {
  preferences.theme.mode = mode;
  writeStorage('theme', mode);
  applyDocumentPreferences();
}

export function toggleThemeMode() {
  setThemeMode(preferences.theme.mode === 'dark' ? 'light' : 'dark');
}

export function setSidebarCollapsed(collapsed: boolean) {
  preferences.sidebar.collapsed = collapsed;
  writeStorage('sidebar-collapsed', collapsed ? '1' : '0');
}

export function setLocalePreference(locale: SupportedLocale) {
  preferences.app.locale = locale;
  writeStorage('locale', locale);
  applyDocumentPreferences();
}

export const usePreferencesStore = defineStore('admin-preferences', () => {
  const isDark = computed(() => preferences.theme.mode === 'dark');
  const direction = computed<'ltr' | 'rtl'>(() =>
    policy.languages[preferences.app.locale]?.direction === 'rtl' ? 'rtl' : 'ltr',
  );
  return {
    preferences,
    isDark,
    direction,
    setThemeMode,
    toggleThemeMode,
    setSidebarCollapsed,
    setLocalePreference,
  };
});
