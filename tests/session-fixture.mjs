import { test as playwright, expect } from 'playwright/test';

export async function answerConfirmation(page, label, message) {
  const dialog = page.locator('.ant-modal-confirm');
  if (message) await expect(dialog).toContainText(message);
  await expect(dialog).toHaveCSS('opacity', '1');
  await dialog.getByRole('button', { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
}

export function defaultAdminOverview(schoolId = 'school') {
  return {
    school_id: schoolId,
    generated_at: '2026-12-09T12:00:00Z',
    pending_reviews: 0,
    pending_community: 0,
    pending_resources: 0,
    pending_avatars: 0,
    pending_nicknames: 0,
    pending_account_deletions: 0,
    pending_teacher_homepage_matches: 0,
    pending_teacher_homepage_requests: 0,
    pending_teacher_homepage_complaints: 0,
    pending_student_verifications: 0,
    pending_teacher_verifications: 0,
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

// The shell probes capabilities and optional management areas on every route.
// Tests that exercise these areas install their own responses on the page.
function backgroundRead({ pathname }) {
  switch (pathname) {
    case '/api/v1/admin/legal/documents': return { json: { items: [] } };
    case '/api/v1/platform/admin/role-templates': return { json: [] };
    case '/api/v1/session/admin/navigation': return { json: { all: false, paths: [] } };
    case '/api/v1/admin/verification/market-policy':
      return { status: 403, json: { code: 'forbidden' } };
  }
  if (/^\/api\/v1\/(?:catalog\/admin\/schools\/[^/]+\/teacher-sites\/(?:review\/sites|allowlist)|admin\/verification\/schools\/[^/]+\/faceid-policy|billing\/resource-prices\/[^/]+)$/.test(pathname)) {
    return { status: 403, json: { code: 'forbidden' } };
  }
}

const base = playwright.extend({
  context: async ({ context }, use) => {
    const missing = new Set();
    await context.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'GET') {
        const response = backgroundRead(url);
        if (response) return route.fulfill(response);
      }
      const key = request.method() + ' ' + url.pathname;
      missing.add(key);
      await route.fulfill({ status: 501, json: { code: 'unmocked_fixture_route' } });
    });
    await use(context);
    expect([...missing], 'Unmocked API calls').toEqual([]);
  },
});

// These suites isolate business-page behavior with HTTP fixtures. The formal
// backend suite exercises actual login, current sessions and revocation.
export const test = base.extend({
  page: async ({ page }, use) => {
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
