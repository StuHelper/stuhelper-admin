import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? '18786'}`;
const policyPath = '/api/v1/groups/operations/archive-settings';
const pagePath = '/qq/groups/operations/archive-settings';
const vocabulary = locale => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/groupArchiveSettings.json`, 'utf8'));
const commonVocabulary = locale => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/page.json`, 'utf8'));

const basePolicy = {
  revision: 1,
  automatic_enrollment: { enabled: false, platforms: [], until: null },
  retention_days: null,
};

test('archive policy requires a cutoff and shows the observed worker revision', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const words = vocabulary(locale);
  const { common } = commonVocabulary(locale);
  let policy = basePolicy;
  let state = 'unreported';
  const writes = [];
  await page.route('**/api/v1/groups?*', route => route.fulfill({ json: { items: [], next_cursor: '' } }));
  await page.route(`**${policyPath}`, async route => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const { expected_revision, ...received } = request.postDataJSON();
      writes.push({ expected_revision, received, key: request.headers()['idempotency-key'] });
      policy = { ...received, revision: expected_revision + 1 };
      state = 'behind';
      return route.fulfill({ json: policy });
    }
    const ready = state === 'applied';
    return route.fulfill({ json: { ...policy, worker: {
      state, reported_revision: ready ? policy.revision : null, reported_at: ready ? '2026-12-05T12:00:00Z' : null,
    } } });
  });
  await page.goto(`${base}/qq/groups?lang=${locale}`);
  await page.getByRole('link', { name: words.title, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  await expect(page.getByText(words.states.unreported, { exact: true })).toBeVisible();

  const save = page.getByRole('button', { name: common.save, exact: true });
  await page.getByLabel(words.enableEnrollment, { exact: true }).check();
  await expect(save).toBeDisabled();
  await page.getByLabel(words.platformQQ, { exact: true }).check();
  await expect(save).toBeDisabled();
  await page.getByLabel(words.deadline, { exact: true }).fill('2099-12-31T20:00:00');
  await page.getByLabel(words.enableCleanup, { exact: true }).check();
  await page.getByLabel(words.retentionDays, { exact: true }).fill('45');
  await save.click();
  await expect(page.getByText(words.states.behind, { exact: true })).toBeVisible();
  expect(writes).toEqual([{
    expected_revision: 1, key: expect.any(String),
    received: { automatic_enrollment: { enabled: true, platforms: ['qq'], until: expect.stringContaining('2099-12-31') }, retention_days: 45 },
  }]);
  state = 'applied';
  await page.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(page.getByText(words.states.applied, { exact: true })).toBeVisible();
  await expect(page.getByTestId('archive-worker-observation')).toContainText(new Intl.NumberFormat(locale).format(2));
});

test('an archive policy conflict keeps the draft for an explicit resubmission', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const words = vocabulary(locale);
  const { common, errors } = commonVocabulary(locale);
  let revision = 1;
  const writes = [];
  await page.route(`**${policyPath}`, async route => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const input = request.postDataJSON();
      writes.push(input.expected_revision);
      if (input.expected_revision === 1) {
        revision = 2;
        return route.fulfill({ status: 409, json: { code: 'groups_conflict' } });
      }
      return route.fulfill({ json: { ...basePolicy, retention_days: input.retention_days, revision: ++revision } });
    }
    const policy = { ...basePolicy, revision, retention_days: revision === 3 ? 60 : null };
    return route.fulfill({ json: { ...policy, worker: { state: 'unreported', reported_revision: null, reported_at: null } } });
  });
  await page.goto(`${base}${pagePath}?lang=${locale}`);
  await page.getByLabel(words.enableCleanup, { exact: true }).check();
  await page.getByLabel(words.retentionDays, { exact: true }).fill('60');
  const save = page.getByRole('button', { name: common.save, exact: true });
  await save.click();
  await expect(page.getByText(errors.conflict, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: common.reloadCompare, exact: true }).click();
  await expect(page.getByText(common.compareNotice, { exact: true })).toBeVisible();
  await expect(page.getByLabel(words.retentionDays, { exact: true })).toHaveValue('60');
  expect(writes).toEqual([1]);
  await save.click();
  await expect(page.getByText(common.saved, { exact: true })).toBeVisible();
  expect(writes).toEqual([1, 2]);
});

test('a denied archive settings read hides the form and management link', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const words = vocabulary(locale);
  const { errors, groups } = commonVocabulary(locale);
  await page.route('**/api/v1/groups?*', route => route.fulfill({ json: { items: [], next_cursor: '' } }));
  await page.route(`**${policyPath}`, route => route.fulfill({ status: 403, json: { code: 'groups_forbidden' } }));
  await page.goto(`${base}/qq/groups?lang=${locale}`);
  await expect(page.getByText(groups.empty, { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: words.title, exact: true })).toHaveCount(0);
  await page.goto(`${base}${pagePath}?lang=${locale}`);
  await expect(page.getByText(errors.forbidden, { exact: true })).toBeVisible();
  await expect(page.getByLabel(words.enableEnrollment, { exact: true })).toHaveCount(0);
});
