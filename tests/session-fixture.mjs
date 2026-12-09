import { test as base, expect } from 'playwright/test';

export function defaultAdminOverview(schoolId = 'school') {
  return {
    school_id: schoolId,
    generated_at: '2026-12-09T12:00:00Z',
    pending_reviews: 0,
    pending_resources: 0,
    pending_verifications: 0,
    pending_feedback: 0,
    pending_refunds: 0,
    pending_open_apps: 0,
    open_guard_cases: 0,
    blocked_storage_jobs: 0,
    outbox_dead_letters: 0,
    guard_tide_mode: 'normal',
    modules: [],
    degraded_modules: [],
  };
}

// These suites isolate business-page behavior with HTTP fixtures. The formal
// backend suite exercises actual login, current sessions and revocation.
export const test = base.extend({
  page: async ({ page }, use) => {
    // Lowest-priority guard prevents unmocked background probes from hitting 127.0.0.1:8080
    // while returning 501 (never 401/403/404) so spec-level denial assertions cannot be masked.
    await page.route('**/api/v1/**', route => {
      const request = route.request();
      return route.fulfill({
        status: 501,
        json: {
          code: 'unmocked_fixture_route',
          detail: `${request.method()} ${new URL(request.url()).pathname}`,
        },
      });
    });
    // Default healthy overview for shell HealthBadge; individual specs override via LIFO page.route().
    await page.route('**/api/v1/admin/overview**', route => {
      const schoolId = new URL(route.request().url()).searchParams.get('school_id') || 'school';
      return route.fulfill({ json: defaultAdminOverview(schoolId) });
    });
    await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: ['moderation.tasks', 'moderation.feedback', 'favorites.manage', 'groups.read', 'groups.manage', 'groups.configure', 'billing.manage', 'billing.commerce', 'billing.resource-price', 'billing.membership', 'billing.wallet', 'billing.resource-unlock', 'notifications.inbox', 'open-platform.data', 'open-platform.manage', 'qq-binding.manage', 'search.query', 'information-query.query', 'storage.custody.operations'] } }));
    await page.route('**/api/v1/auth/session', route => route.fulfill({
      status: 401, json: { code: 'unauthenticated' },
    }));
    await use(page);
  },
});
export { expect };
