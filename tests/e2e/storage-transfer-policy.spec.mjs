import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');
const MiB = 1024 * 1024;

test('edits shared cloud account transfer limits with slot-scaled minimum, retry, conflict reload and revocation', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const fromLocale = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  const m = fromLocale('storageTransferPolicy');
  const { common } = fromLocale('page');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text());
  });

  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({ json: { items: [] } }));
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: 'a'.repeat(43) }]);
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['storage.operations.transfer-policy.manage'] },
  }));
  // Administrator holds only transfer-policy permission, not storage.operations.read.
  await page.route('**/api/v1/storage/operations?*', (route) => route.fulfill({
    status: 403, json: { code: 'storage_forbidden' },
  }));

  const limits = {
    account_transfers: 8,
    account_bytes_per_second: 64 * MiB,
    minimum_bytes_per_second_per_slot: 2 * MiB,
  };
  let policy = {
    revision: 1,
    account_transfers: 4,
    account_bytes_per_second: 32 * MiB,
  };
  let outcome = 'uncertain_once';
  const writes = [];

  await page.route('**/api/v1/storage/operations/transfer-policy', (route) => {
    if (route.request().method() === 'GET') {
      if (outcome === 'denied') return route.fulfill({ status: 403, json: { code: 'storage_forbidden' } });
      return route.fulfill({ json: { policy, limits } });
    }
    expect(route.request().method()).toBe('PUT');
    const body = route.request().postDataJSON();
    writes.push({
      body,
      key: route.request().headers()['idempotency-key'],
      csrf: route.request().headers()['x-csrf-token'],
    });
    if (outcome === 'uncertain_once') {
      outcome = 'success';
      policy = { ...body, revision: policy.revision + 1 };
      return route.abort('failed');
    }
    if (outcome === 'conflict') {
      policy = { revision: 5, account_transfers: 2, account_bytes_per_second: 16 * MiB };
      return route.fulfill({ status: 409, json: { code: 'storage_conflict' } });
    }
    if (outcome === 'denied') {
      return route.fulfill({ status: 403, json: { code: 'storage_forbidden' } });
    }
    return route.fulfill({ json: { policy, limits } });
  });

  await page.goto(`${base}/storage?lang=${locale}`);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  const card = page.getByTestId('storage-transfer-policy');
  await expect(card.getByRole('heading', { name: m.title, exact: true })).toBeVisible();
  const form = card.getByRole('form', { name: m.title, exact: true });
  const slots = form.getByLabel(m.accountTransfers, { exact: true });
  const rate = form.getByLabel(m.accountRate, { exact: true });
  const save = form.getByRole('button', { name: common.save, exact: true });

  await expect(slots).toHaveValue('4');
  await expect(rate).toHaveValue('32');
  await expect(save).toBeDisabled();
  await expect(form.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);

  // Exceeds slot ceiling (max 8)
  await slots.fill('9');
  await expect(slots).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();

  // Below slot-scaled minimum (3 slots * 2 MiB/s = 6 MiB/s)
  await slots.fill('3');
  await rate.fill('5');
  await expect(rate).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();

  await rate.fill('20');
  await expect(save).toBeEnabled();
  await save.click();

  await form.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(form.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual({
    body: { revision: 1, account_transfers: 3, account_bytes_per_second: 20 * MiB },
    key: expect.any(String),
    csrf: 'a'.repeat(43),
  });
  expect(writes[1]).toEqual(writes[0]);

  await expect.poll(() => form.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= -1 && bounds.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);

  outcome = 'conflict';
  await rate.fill('24');
  await save.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(save).toBeDisabled();
  await form.getByRole('button', { name: m.reloadCurrent, exact: true }).click();
  await expect(slots).toHaveValue('2');
  await expect(rate).toHaveValue('16');
  await expect(save).toBeDisabled();

  outcome = 'denied';
  await rate.fill('12');
  await save.click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
