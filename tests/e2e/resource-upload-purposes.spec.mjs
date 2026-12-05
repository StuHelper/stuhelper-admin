import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');

test('switches authorized school resource upload purpose with retry, conflict reload and revocation clear', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const fromLocale = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  const m = fromLocale('resourceUploadPurposes');
  const { common } = fromLocale('page');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text());
  });

  await schoolSession(page, 'buaa');
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({ json: { items: [] } }));
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: 'a'.repeat(43) }]);
  // School-scoped administrator with only resources.upload-purpose.manage (no global resources.policy.manage).
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['resources.upload-purpose.manage'] },
  }));
  await page.route('**/api/v1/resources/admin/policy', (route) => route.fulfill({
    status: 403, json: { code: 'resources_permission_denied' },
  }));

  let rows = [
    {
      school_id: 'buaa',
      access: 'public',
      purpose: 'resources_buaa_public',
      revision: 1,
      candidates: ['resources_buaa_public', 'resources_buaa_public_alt'],
    },
    {
      school_id: 'buaa',
      access: 'restricted',
      purpose: 'resources_buaa_restricted',
      revision: 0,
      candidates: ['resources_buaa_restricted'],
    },
  ];
  let outcome = 'uncertain_once';
  const writes = [];

  await page.route('**/api/v1/resources/admin/upload-purposes', (route) => {
    if (outcome === 'denied') return route.fulfill({ status: 403, json: { code: 'resources_permission_denied' } });
    return route.fulfill({ json: { items: rows } });
  });
  await page.route('**/api/v1/resources/admin/upload-purposes/buaa/public', (route) => {
    expect(route.request().method()).toBe('PUT');
    const body = route.request().postDataJSON();
    writes.push({
      body,
      key: route.request().headers()['idempotency-key'],
      csrf: route.request().headers()['x-csrf-token'],
    });
    if (outcome === 'uncertain_once') {
      outcome = 'success';
      rows = rows.map((row) => (row.access === 'public' ? { ...row, purpose: body.purpose, revision: row.revision + 1 } : row));
      return route.abort('failed');
    }
    if (outcome === 'conflict') {
      rows = rows.map((row) => (row.access === 'public' ? { ...row, purpose: 'resources_buaa_public', revision: 4 } : row));
      return route.fulfill({ status: 409, json: { code: 'resources_conflict' } });
    }
    if (outcome === 'denied') {
      return route.fulfill({ status: 403, json: { code: 'resources_permission_denied' } });
    }
    return route.fulfill({ json: rows[0] });
  });

  await page.goto(`${base}/resources/upload-settings?lang=${locale}`);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  const card = page.getByTestId('resource-upload-purposes');
  await expect(card.getByRole('heading', { name: m.title, exact: true })).toBeVisible();
  await expect(card.getByText('Demo University').first()).toBeVisible();
  await expect(card.getByText(m.singleCandidate, { exact: true })).toBeVisible();

  const publicForm = card.getByRole('form', { name: `Demo University · ${m.access.public}`, exact: true });
  const save = publicForm.getByRole('button', { name: common.save, exact: true });
  await expect(save).toBeDisabled();
  await expect(publicForm.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);

  await publicForm.locator('.ant-select').click();
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('resources_buaa_public_alt', { exact: true }).click();
  await expect(save).toBeEnabled();
  await save.click();

  await publicForm.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(publicForm.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual({
    body: { revision: 1, purpose: 'resources_buaa_public_alt' },
    key: expect.any(String),
    csrf: 'a'.repeat(43),
  });
  expect(writes[1]).toEqual(writes[0]);

  await expect.poll(() => card.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= -1 && bounds.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);

  outcome = 'conflict';
  await publicForm.locator('.ant-select').click();
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('resources_buaa_public', { exact: true }).click();
  await save.click();
  await expect(publicForm.getByRole('alert')).toBeVisible();
  await expect(save).toBeDisabled();
  await publicForm.getByRole('button', { name: m.reloadCurrent, exact: true }).click();
  await expect(save).toBeDisabled();

  outcome = 'denied';
  await publicForm.locator('.ant-select').click();
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('resources_buaa_public_alt', { exact: true }).click();
  await save.click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
