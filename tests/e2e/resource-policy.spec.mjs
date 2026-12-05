import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');
const MiB = 1024 * 1024;
const limits = {
  allowed_types: ['application/pdf', 'text/plain'],
  max_file_size: 80 * MiB,
  max_package_bytes: 250 * MiB,
  max_package_files: 30,
  max_package_parts: 100,
};

test('edits resource upload and package settings in every language without exposing internal fields', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const fromLocale = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  const m = fromLocale('resourcePolicy');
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
    json: { api_version: 1, capabilities: ['resources.manage', 'resources.policy.manage'] },
  }));

  let policy = {
    revision: 0,
    allowed_types: ['application/pdf'],
    max_file_size: 30 * MiB,
    max_package_bytes: 120 * MiB,
    max_package_files: 10,
    max_package_parts: 4,
    package_ttl_seconds: 900,
  };
  const written = [];
  await page.route('**/api/v1/resources/admin/upload-purposes', (route) => route.fulfill({
    status: 403, json: { code: 'resources_permission_denied' },
  }));
  await page.route('**/api/v1/resources/admin/policy', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { ...policy, limits } });
    const body = request.postDataJSON();
    written.push({
      key: request.headers()['idempotency-key'],
      csrf: request.headers()['x-csrf-token'],
      body,
    });
    policy = { ...body, revision: policy.revision + 1 };
    return route.fulfill({ json: policy });
  });
  await page.goto(`${base}/resources/upload-settings?lang=${locale}`);

  await expect(page.getByRole('heading', { name: m.title, exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  const form = page.getByRole('group', { name: m.upload, exact: true }).locator('..');
  const size = form.getByLabel(m.maxFile, { exact: true });
  const save = form.getByRole('button', { name: common.save, exact: true });
  await expect(size).toHaveValue('30');
  await expect(save).toBeDisabled();
  await expect(form.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);
  await size.fill('90');
  await expect(save).toBeDisabled();
  await size.fill('45');

  await form.getByLabel(m.allowedTypes, { exact: true }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText('TXT', { exact: true }).click();
  await size.focus();
  await save.click();
  await expect.poll(() => written.length).toBe(1);
  expect(written[0].key).toBeTruthy();
  expect(written[0].csrf).toHaveLength(43);
  expect(written[0].body).toEqual({ ...policy, revision: 0 });
  expect(policy.allowed_types).toEqual(['application/pdf', 'text/plain']);
  expect(policy.max_file_size).toBe(45 * MiB);
  await expect(page.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  await expect(save).toBeDisabled();
  await expect.poll(() => form.evaluate((node) => {
    const { left, right } = node.getBoundingClientRect();
    return left >= -1 && right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);
  expect(errors).toEqual([]);
});
