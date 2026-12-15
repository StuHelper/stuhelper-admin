import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) =>
  JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = 'http://127.0.0.1:18786';

test('overview opens the selected avatar or nickname tab for profile reviewers', async ({ page }, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: {
    api_version: 1, capabilities: ['media.avatar-review', 'profiles.nickname-review'],
  } }));
  for (const path of ['media/review/profile-avatars', 'profiles/admin/nickname-reviews']) {
    await page.route(`**/api/v1/${path}?**`, route => route.fulfill({ json: { items: [] } }));
  }
  for (const [key, id, labels] of [
    ['avatars', 'avatar-review-queue', all.avatarReview],
    ['nicknames', 'nickname-review-queue', all.nicknameReview],
  ]) {
    await page.goto(`${base}/?lang=${info.project.metadata.locale}&school=school`);
    await page.getByTestId('overview-todo-grid').getByText(all.overview.todo[key], { exact: true }).click();
    await expect(page.getByRole('tab', { name: labels.title, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId(id).getByText(labels.empty, { exact: true })).toBeVisible();
  }
});

test('overview hides unauthorized todos, retries partial degradation, and toggles module health details', async ({
  page,
}, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  const num = (value) => new Intl.NumberFormat(info.project.metadata.locale).format(value);
  let storageDegraded = true;

  await page.route('**/api/v1/admin/overview**', (route) =>
    route.fulfill({
      json: {
        school_id: 'school',
        generated_at: '2026-12-09T12:00:00Z',
        pending_reviews: 2,
        pending_resources: 1,
        pending_avatars: 3,
        pending_nicknames: 4,
        pending_teacher_homepage_matches: 5,
        pending_teacher_homepage_requests: 6,
        pending_teacher_homepage_complaints: 7,
        pending_account_deletions: 0,
        blocked_storage_jobs: storageDegraded ? undefined : 3,
        guard_tide_mode: 'exams',
        modules: [
          { id: 'platform', state: 'ready', health: 'available', ready: true },
          { id: 'reviews', state: 'failed', health: 'unavailable', ready: false },
        ],
        degraded_modules: storageDegraded ? ['storage'] : [],
      },
    }),
  );

  await page.goto(`${base}/?lang=${info.project.metadata.locale}&school=school`);
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr',
  );

  const section = page.getByRole('region', {
    name: all.overview.todoTitle,
    exact: true,
  });
  await expect(section.getByText(all.overview.todo.moderation, { exact: true })).toBeVisible();
  // Omitted verification count stays hidden.
  await expect(section.getByText(all.overview.todo.verification, { exact: true })).toHaveCount(0);
  await expect(section.getByText(all.overview.todo.studentVerification, { exact: true })).toHaveCount(0);
  await expect(section.getByText(all.overview.todo.teacherVerification, { exact: true })).toHaveCount(0);
  for (const [key, count, href] of [
    ['avatars', 3, '/moderation/queue?tab=avatars&school=school'],
    ['nicknames', 4, '/moderation/queue?tab=nicknames&school=school'],
    ['teacherHomepageMatches', 5, '/catalog/teacher-sites/matching?school=school'],
    ['teacherHomepageRequests', 6, '/catalog/teacher-sites/requests?school=school'],
    ['teacherHomepageComplaints', 7, '/moderation/queue?state=waiting&type=teacher_homepage&school=school'],
    ['accountDeletions', 0, '/system/closures?actionable=1'],
  ]) {
    const link = section.locator(`a[href="${href}"]`);
    await expect(link.getByText(all.overview.todo[key], { exact: true })).toBeVisible();
    await expect(link.locator('p')).toHaveText(num(count));
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Degraded storage banner offers retry.
  const degradedAlert = page.getByTestId('overview-degraded-alert');
  await expect(degradedAlert).toBeVisible();

  storageDegraded = false;
  await degradedAlert.getByRole('button').click();
  await expect(degradedAlert).toHaveCount(0);
  await expect(
    section.locator('a[href="/storage"]').getByText(num(3), { exact: true }),
  ).toBeVisible();

  // Module health table expands and collapses cleanly.
  await page.getByRole('button', { name: all.overview.showModules, exact: true }).click();
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'reviews' })
      .getByText(all.overview.healthStates.unavailable, { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: all.overview.hideModules, exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'reviews' })).toHaveCount(0);
});
