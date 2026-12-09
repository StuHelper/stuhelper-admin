import { setupWorker } from 'msw/browser';

import { adminMockHandlers } from './handlers';

export async function startMswBrowser(): Promise<void> {
  const worker = setupWorker(...adminMockHandlers);
  const scope = import.meta.env.BASE_URL || '/';
  await worker.start({
    onUnhandledRequest: 'bypass',
    serviceWorker: {
      url: '/__msw__/mockServiceWorker.js',
      options: { scope },
    },
  });
}
