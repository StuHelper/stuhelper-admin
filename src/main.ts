import {
  applyDocumentPreferences,
  isSupportedLocale,
  setLocalePreference,
} from './stores/preferences';

async function initApplication() {
  const language = new URLSearchParams(window.location.search).get('lang');
  if (isSupportedLocale(language)) {
    setLocalePreference(language);
  } else {
    applyDocumentPreferences();
  }

  // Dev-only MSW mock service worker: statically eliminated from production builds.
  if (import.meta.env.DEV && import.meta.env.VITE_MSW === '1') {
    const { startMswBrowser } = await import('./mocks/browser');
    await startMswBrowser();
  }

  const { bootstrap } = await import('./bootstrap');
  await bootstrap();
}

void initApplication();
