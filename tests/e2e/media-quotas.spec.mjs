import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');
const mib = 1024 * 1024;
const api = '**/api/v1/media/admin/policy';
const limits = {
  max_open_uploads: 15,
  max_files_per_owner: 999,
  max_versions: 50,
  max_archive_files: 30,
  max_archive_bytes: 250 * mib,
};
const initial = {
  revision: 7,
  max_open_uploads: 10,
  max_files_per_owner: 100,
  max_versions: 10,
  max_archive_files: 15,
  max_archive_bytes: 120 * mib,
};

async function setup(page, locale) {
  const read = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({ json: { items: [] } }));
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: 'a'.repeat(43) }]);
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['media.policy.manage'] },
  }));
  await page.route('**/api/v1/media/admin/lifecycle-policy', (route) => route.fulfill({ json: {
    revision: 1, upload_ttl_seconds: 900, unreferenced_ttl_seconds: 3600, pending_approval_ttl_seconds: 86_400,
  } }));
  await page.route('**/api/v1/media/admin/upload-purposes', (route) => route.fulfill({ json: { items: [] } }));
  return { messages: read('mediaQuotas'), common: read('page').common };
}

test('edits media quotas under operations in every language without internal fields', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const { messages, common } = await setup(page, locale);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text());
  });
  let policy = initial;
  const writes = [];
  await page.route(api, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { policy, limits } });
    expect(request.method()).toBe('PUT');
    const body = request.postDataJSON();
    writes.push({ body, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'] });
    policy = { ...body, revision: policy.revision + 1 };
    return route.fulfill({ json: policy });
  });
  await page.goto(`${base}/system/operations?lang=${locale}`);
  await page.getByRole('link', { name: messages.title, exact: true }).click();
  const heading = page.getByRole('heading', { name: messages.title, exact: true });
  await expect(heading).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');

  const form = page.getByRole('form', { name: messages.title, exact: true });
  const save = form.getByRole('button', { name: common.save, exact: true });
  await expect(form.getByRole('spinbutton')).toHaveCount(5);
  await expect(form.getByRole('group', { name: messages.upload, exact: true })).toBeVisible();
  await expect(form.getByRole('group', { name: messages.archive, exact: true })).toBeVisible();
  const open = form.getByLabel(messages.openUploads, { exact: true });
  const size = form.getByLabel(messages.archiveSize, { exact: true });
  await expect(open).toHaveValue('10');
  await expect(size).toHaveValue('120');
  await expect.poll(() => open.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await expect(save).toBeDisabled();
  await expect(form.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);
  await open.fill('16');
  await expect(open).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();
  await open.fill('7');
  await size.fill('90.5');
  await save.click();

  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({ ...initial, max_open_uploads: 7, max_archive_bytes: 90.5 * mib });
  expect(writes[0].key).toMatch(/^[\da-f-]{36}$/i);
  expect(writes[0].csrf).toHaveLength(43);
  await expect(page.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  await expect(save).toBeDisabled();
  await size.fill('80');
  await save.click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body).toEqual({ ...initial, revision: 8, max_open_uploads: 7, max_archive_bytes: 80 * mib });
  expect(writes[1].key).not.toBe(writes[0].key);
  await expect(save).toBeDisabled();
  await expect.poll(() => form.evaluate((node) => {
    const { left, right } = node.getBoundingClientRect();
    return left >= -1 && right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);
  expect(errors).toEqual([]);
});

test('loads a newer media quota revision after a conflict and clears revoked data', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const { messages, common } = await setup(page, locale);
  let policy = initial;
  let denied = false;
  await page.route(api, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { policy, limits } });
    if (denied) return route.fulfill({ status: 403, json: { code: 'media_permission_denied' } });
    const body = request.postDataJSON();
    expect(body.revision).toBe(7);
    policy = { ...initial, revision: 8, max_open_uploads: 5 };
    return route.fulfill({ status: 409, json: { code: 'media_conflict' } });
  });
  await page.goto(`${base}/system/media-quotas?lang=${locale}`);
  const open = page.getByLabel(messages.openUploads, { exact: true });
  const save = page.getByRole('form', { name: messages.title, exact: true }).getByRole('button', { name: common.save, exact: true });
  await open.fill('7');
  await save.click();
  await expect(open).toHaveValue('7');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: messages.reloadCurrent, exact: true }).click();
  await expect(open).toHaveValue('5');
  await expect(save).toBeDisabled();
  await open.fill('6');
  denied = true;
  await save.click();
  await expect(page.getByRole('spinbutton')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeVisible();
});
