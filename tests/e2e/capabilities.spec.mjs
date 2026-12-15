import { readFileSync } from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const paths = ['/moderation/queue', '/moderation/feedback', '/billing/refunds', '/billing/accounts', '/billing/memberships', '/billing/config', '/qq/groups', '/qq/groups/group-1/settings', '/qq-binding', '/open-platform', '/system/lookup', '/storage/custody'];
const capabilities = ['billing.manage', 'groups.manage', 'qq-binding.manage', 'open-platform.manage', 'information-query.query', 'storage.custody.operations'];

async function openMobileMenu(page, isMobile, locale) {
  if (!isMobile) return;
  const { preferences, page: { framework } } = JSON.parse(readFileSync(`src/locales/${locale}.json`, 'utf8'));
  await page.getByRole('button', { name: preferences.sidebar.expand, exact: true }).click();
  await expect(page.getByRole('dialog', { name: framework.title, exact: true })).toBeVisible();
}

test('disabled module direct routes never mount business pages', async ({ page }) => {
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: [] } }));
  const requests = [];
  page.on('request', request => { if (/\/api\/v1\/(moderation|billing|groups|qq-binding|open-platform|information-query|storage\/custody)(?:\/|\?|$)/.test(request.url())) requests.push(request.url()); });
  for (const path of paths) {
    await page.goto(`${base}${path}`);
    await expect(page.locator('.ant-result-info')).toBeVisible();
    await expect(page.locator('.ant-result-404')).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});

test('menus follow deployment capabilities and discovery failure keeps entries', async ({ page, isMobile }, info) => {
  const { locale } = info.project.metadata;
  await schoolSession(page, 'school', false);
  await page.route('**/api/v1/session/admin/navigation', route => route.fulfill({ json: {
    all: false, paths: ['/system/roles', '/qq/groups', '/qq-binding', '/open-platform'],
  } }));
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: [] } }));
  await page.goto(`${base}/system/roles?lang=${locale}`);
  await openMobileMenu(page, isMobile, locale);
  await expect(page.locator('a[href="/system/roles"]').first()).toBeAttached();
  for (const path of paths) await expect(page.locator(`a[href="${path}"]`)).toHaveCount(0);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities } }));
  await page.reload();
  await openMobileMenu(page, isMobile, locale);
  await expect(page.locator('a[href="/qq/groups"]').first()).toBeAttached();
  await expect(page.locator('a[href="/qq-binding"]').first()).toBeAttached();
  await expect(page.locator('a[href="/open-platform"]').first()).toBeAttached();
  await expect(page.locator('a[href="/billing/config"]')).toHaveCount(0);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ status: 503, json: { code: 'unavailable' } }));
  await page.reload();
  await openMobileMenu(page, isMobile, locale);
  await expect(page.locator('a[href="/qq/groups"]').first()).toBeAttached();
  await expect(page.locator('a[href="/billing/config"]')).toHaveCount(0);
});

test('the feedback inbox is unavailable when only moderation tasks are enabled', async ({ page, isMobile }, info) => {
  await page.route('**/api/v1/**', route => route.fulfill({ status: 404, json: { code: 'not_found' } }));
  await schoolSession(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: ['moderation.tasks'] } }));
  await page.route('**/api/v1/admin/overview**', route =>
    route.fulfill({
      json: {
        school_id: 'school',
        generated_at: '2026-12-09T12:00:00Z',
        pending_reviews: 0,
        guard_tide_mode: 'normal',
        modules: [],
        degraded_modules: [],
      },
    }),
  );
  await page.route(/\/api\/v1\/moderation\/tasks(?:\/page)?(?:\?|$)/, route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith('/page') ? { items: [], next_cursor: '' } : [] });
  });
  const calls = [];
  await page.route('**/api/v1/moderation/feedback**', route => {
    calls.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404, json: { code: 'not_found' } });
  });
  const locale = info.project.metadata.locale;
  await page.goto(`${base}/?lang=${locale}`);
  await expect(page.locator('main a[href^="/moderation/queue"]').first()).toBeVisible();
  await expect.soft(page.locator('main a[href="/moderation/feedback"]')).toHaveCount(0);
  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  await openMobileMenu(page, isMobile, locale);
  await expect(page.locator('a[href^="/moderation/queue"]').first()).toBeAttached();
  await expect.soft(page.locator('a[href="/moderation/feedback"]')).toHaveCount(0);
  await page.goto(`${base}/moderation/feedback?lang=${locale}`);
  await expect.soft(page.locator('.ant-result-info')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(calls).toEqual([]);
});
