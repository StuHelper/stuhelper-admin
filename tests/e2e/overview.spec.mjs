import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) =>
  JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = 'http://127.0.0.1:18786';

async function fits(page, info) {
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr',
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
}

test('overview loads all authorized counts via one aggregated request, hides unauthorized cards, and recovers partial degradation', async ({
  page,
}, info) => {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents**', (route) =>
    route.fulfill({ status: 403, json: { code: 'forbidden' } }),
  );
  const all = catalogue(info);
  const num = (value) => new Intl.NumberFormat(info.project.metadata.locale).format(value);

  const legacyPaginationHits = [];
  for (const pattern of [
    '**/api/v1/moderation/tasks**',
    '**/api/v1/moderation/feedback**',
    '**/api/v1/media/review/profile-avatars**',
    '**/api/v1/profiles/admin/nickname-reviews**',
    '**/api/v1/profiles/admin/closures**',
    '**/api/v1/catalog/admin/schools/*/teacher-sites/**',
    '**/api/v1/admin/verification/**',
    '**/api/v1/billing/admin/refunds**',
    '**/api/v1/open-platform/admin/apps**',
    '**/api/v1/storage/operations**',
  ]) {
    await page.route(pattern, (route) => {
      legacyPaginationHits.push(route.request().url());
      return route.fulfill({ status: 500, json: { code: 'unexpected_pagination' } });
    });
  }

  let overviewCalls = 0;
  let storageDegraded = true;
  await page.route('**/api/v1/admin/overview**', (route) => {
    overviewCalls += 1;
    return route.fulfill({
      json: {
        school_id: 'school',
        generated_at: '2026-12-09T12:00:00Z',
        pending_reviews: 3,
        pending_resources: 1,
        pending_verifications: 2,
        pending_feedback: 2,
        pending_refunds: 4,
        open_guard_cases: 1,
        blocked_storage_jobs: storageDegraded ? undefined : 3,
        outbox_dead_letters: 0,
        oldest_pending_at: '2026-12-09T10:00:00Z',
        guard_tide_mode: 'normal',
        modules: [
          { id: 'platform', state: 'ready', health: 'available', ready: true },
          {
            id: 'storage',
            state: 'ready',
            health: storageDegraded ? 'unavailable' : 'available',
            ready: !storageDegraded,
          },
        ],
        degraded_modules: storageDegraded ? ['storage'] : [],
      },
    });
  });

  await page.goto(`${base}/?lang=${info.project.metadata.locale}`);

  const cardOf = (label) =>
    page.getByRole('link').filter({ has: page.getByText(label, { exact: true }) });

  await expect(cardOf(all.overview.todo.refunds)).toContainText(num(4));
  await expect(cardOf(all.overview.todo.feedback)).toContainText(num(2));
  await expect(cardOf(all.overview.todo.verification)).toContainText(num(2));
  await expect(cardOf(all.overview.todo.verification)).toHaveAttribute('href', '/verification');
  await expect(cardOf(all.overview.todo.studentVerification)).toHaveCount(0);
  await expect(cardOf(all.overview.todo.teacherVerification)).toHaveCount(0);
  await expect(cardOf(all.overview.todo.moderation)).toContainText(num(3));
  // Unauthorized openPlatform count omitted by server: card stays hidden.
  await expect(page.getByText(all.overview.todo.openPlatform, { exact: true })).toHaveCount(0);

  // Degraded storage alert appears; retry loads recovered overview in 1 request.
  await expect(page.getByTestId('overview-degraded-alert')).toBeVisible();
  storageDegraded = false;
  await page.getByTestId('overview-degraded-alert').getByRole('button').click();
  await expect(page.getByTestId('overview-degraded-alert')).toHaveCount(0);
  await expect(cardOf(all.overview.todo.storage)).toContainText(num(3));

  expect(overviewCalls).toBe(2);
  expect(legacyPaginationHits).toEqual([]);
  await fits(page, info);
});
