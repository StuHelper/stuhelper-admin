import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');
const initial = {
  revision: 4,
  upload_ttl_seconds: 61,
  unreferenced_ttl_seconds: 3600,
  pending_approval_ttl_seconds: 86_400,
};
const quota = {
  revision: 7,
  max_open_uploads: 10,
  max_files_per_owner: 100,
  max_versions: 10,
  max_archive_files: 15,
  max_archive_bytes: 125_829_120,
};

test('saves media lifetime separately from quotas and keeps revocation and ordering safe', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const read = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  const media = read('mediaQuotas');
  const lifetime = read('mediaLifecycle');
  const { common } = read('page');
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({ json: { items: [] } }));
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: 'a'.repeat(43) }]);
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['media.policy.manage'] },
  }));
  let quotaWrites = 0;
  await page.route('**/api/v1/media/admin/upload-purposes', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/media/admin/policy', (route) => {
    if (route.request().method() !== 'GET') quotaWrites++;
    return route.fulfill({ json: { policy: quota, limits: {
      max_open_uploads: 25, max_files_per_owner: 1000, max_versions: 30, max_archive_files: 100,
      max_archive_bytes: 1_073_741_824,
    } } });
  });

  let policy = initial;
  let outcome = 'success';
  const writes = [];
  await page.route('**/api/v1/media/admin/lifecycle-policy', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: policy });
    expect(request.method()).toBe('PUT');
    const body = request.postDataJSON();
    writes.push({ body, key: request.headers()['idempotency-key'], csrf: request.headers()['x-csrf-token'] });
    if (outcome === 'denied') return route.fulfill({ status: 403, json: { code: 'media_permission_denied' } });
    if (outcome === 'conflict') {
      policy = { ...policy, revision: 8, upload_ttl_seconds: 90 };
      return route.fulfill({ status: 409, json: { code: 'media_conflict' } });
    }
    policy = { ...body, revision: policy.revision + 1 };
    return route.fulfill({ json: policy });
  });

  await page.goto(`${base}/system/media-quotas?lang=${locale}`);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  await expect(page.getByRole('heading', { name: lifetime.title, exact: true })).toBeVisible();
  await expect(page.getByText(lifetime.description, { exact: true })).toBeVisible();
  const quotas = page.getByRole('form', { name: media.title, exact: true });
  const form = page.getByRole('form', { name: lifetime.title, exact: true });
  const open = quotas.getByLabel(media.openUploads, { exact: true });
  const upload = form.getByLabel(lifetime.upload, { exact: true });
  const orphan = form.getByLabel(lifetime.unreferenced, { exact: true });
  const pending = form.getByLabel(lifetime.pending, { exact: true });
  const save = form.getByRole('button', { name: common.save, exact: true });
  await expect(upload).toHaveValue('61');
  await expect(form.getByRole('spinbutton')).toHaveCount(3);
  await expect(form.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);
  await expect(save).toBeDisabled();
  await open.fill('8');
  await upload.fill('30');
  await expect(upload).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();
  await upload.fill('3601');
  await expect(save).toBeDisabled();
  await upload.fill('120');
  await pending.fill('86401');
  await expect(save).toBeDisabled();
  await pending.fill('3600');
  await orphan.fill('3600');
  await save.click();
  await expect(form.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toEqual({ ...initial, upload_ttl_seconds: 120, pending_approval_ttl_seconds: 3600 });
  expect(writes[0].key).toMatch(/^[\da-f-]{36}$/i);
  expect(writes[0].csrf).toHaveLength(43);
  expect(quotaWrites).toBe(0);
  await expect(open).toHaveValue('8');
  await expect(quotas.getByRole('button', { name: common.save, exact: true })).toBeEnabled();
  await expect.poll(() => form.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= -1 && bounds.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);
  await expect.poll(() => upload.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);

  outcome = 'conflict';
  await upload.fill('121');
  await save.click();
  await expect(form.getByRole('alert')).toBeVisible();
  expect(writes[1].body.revision).toBe(5);
  await expect(upload).toHaveValue('121');
  await expect(save).toBeDisabled();
  await form.getByRole('button', { name: lifetime.reloadCurrent, exact: true }).click();
  await expect(upload).toHaveValue('90');
  await expect(open).toHaveValue('8');

  outcome = 'denied';
  await upload.fill('100');
  await save.click();
  await expect(page.getByRole('spinbutton')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeVisible();
  expect(writes[2].body.revision).toBe(8);
  expect(quotaWrites).toBe(0);
});
