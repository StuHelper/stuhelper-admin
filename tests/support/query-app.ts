import { VueQueryPlugin } from '@tanstack/vue-query';
import { createApp } from 'vue';
import { routeLocationKey, START_LOCATION } from 'vue-router';

import { createAdminQueryClient } from '#/app/queryClient';

export function createQueryApp(...args: Parameters<typeof createApp>) {
  return createApp(...args).use(VueQueryPlugin, { queryClient: createAdminQueryClient() });
}

// Standalone views have no RouterView and start without a school query.
export function createStandaloneApp(...args: Parameters<typeof createApp>) {
  return createQueryApp(...args).provide(routeLocationKey, START_LOCATION);
}
