import { inject, type InjectionKey, ref } from 'vue';

import { getCapabilities } from '../features/overview/api';
import { Http } from './api/http';

/** Deployment capabilities only control presentation; APIs authorize each request. */
export function createCapabilities(fetcher: typeof fetch) {
  const status = ref<'error' | 'loading' | 'ready'>('loading');
  const names = ref<ReadonlySet<string>>(new Set());
  const has = (required: string) => status.value === 'error' || (status.value === 'ready' && names.value.has(required));
  async function load() {
    try {
      const result = await getCapabilities(new Http(fetcher));
      names.value = new Set(result.capabilities);
      status.value = 'ready';
    } catch {
      // Discovery failure keeps entries available; the server decides access.
      status.value = 'error';
    }
  }
  return { status, has, load };
}
export const capabilitiesKey: InjectionKey<ReturnType<typeof createCapabilities>> = Symbol('capabilities');
export function useCapabilities() {
  const value = inject(capabilitiesKey);
  if (!value) throw new Error('Capabilities store is not installed');
  return value;
}

export const avatarReviewCapability = 'media.avatar-review';
export const nicknameReviewCapability = 'profiles.nickname-review';
export const screeningConfigCapability = 'profiles.screening-config';

export function routeCapabilityAvailable(path: string, has: (required: string) => boolean): boolean {
  const required = routeCapability(path);
  if (!required || has(required)) return true;
  if (path === '/storage/custody') return has('storage.custody.operations.policy.manage');
  if (path === '/qq-binding') return has('qq-binding.bot-replies.manage');
  if (path === '/resources/upload-settings') return has('resources.upload-purpose.manage');
  return path === '/moderation/queue' &&
    [avatarReviewCapability, nicknameReviewCapability, screeningConfigCapability].some((capability) => has(capability));
}

/** The same mapping controls menus, direct URLs and nested group pages. */
export function routeCapability(path: string): string | undefined {
  if (path === '/billing/refunds' || path === '/billing/memberships') return 'billing.commerce';
  if (path.startsWith('/billing/')) return 'billing.manage';
  if (path === '/qq/groups' || path.startsWith('/qq/groups/')) return 'groups.manage';
  if (path === '/moderation/feedback') return 'moderation.feedback';
  if (path === '/moderation/queue') return 'moderation.tasks';
  if (path === '/moderation/reading-cases') return 'guard.evidence.read';
  if (path === '/system/access-guard' || path === '/guard') return 'guard.view';
  if (path === '/qq-binding') return 'qq-binding.manage';
  if (path === '/open-platform' || path === '/open-platform/overdue') return 'open-platform.manage';
  if (path === '/storage/custody') return 'storage.custody.operations';
  if (path === '/storage/admissions' || path === '/storage/restricted-intake') return 'storage.admissions';
  if (path === '/system/information-query-settings') return 'information-query.settings.manage';
  if (path === '/system/notification-settings') return 'notifications.configure';
  if (path === '/system/recommendation-settings') return 'reviews.moderate';
  if (path === '/system/heat-weights') return 'reviews.heat-weights';
  if (path === '/resources/upload-settings') return 'resources.policy.manage';
  if (path === '/system/media-quotas') return 'media.policy.manage';
  if (path === '/system/lookup') return 'information-query.query';
  if (path === '/system/closure-audit') return 'profiles.manage';
  return undefined;
}
