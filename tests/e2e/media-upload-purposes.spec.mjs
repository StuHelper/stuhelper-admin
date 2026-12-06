import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');
const MiB = 1024 * 1024;

test('edits non-resource media upload limits with ceiling validation, retry, conflict reload and revocation', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const fromLocale = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  const m = fromLocale('mediaPurposePolicy');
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
    json: { api_version: 1, capabilities: ['media.policy.manage'] },
  }));
  await page.route('**/api/v1/media/admin/policy', (route) => route.fulfill({
    json: {
      policy: {
        revision: 1,
        max_open_uploads: 10,
        max_files_per_owner: 100,
        max_versions: 10,
        max_archive_files: 15,
        max_archive_bytes: 120 * MiB,
      },
      limits: {
        max_open_uploads: 20,
        max_files_per_owner: 500,
        max_versions: 30,
        max_archive_files: 100,
        max_archive_bytes: 1024 * MiB,
      },
    },
  }));
  await page.route('**/api/v1/media/admin/lifecycle-policy', (route) => route.fulfill({
    json: {
      revision: 1,
      upload_ttl_seconds: 900,
      unreferenced_ttl_seconds: 3600,
      pending_approval_ttl_seconds: 86_400,
    },
  }));

  let avatar = {
    purpose: 'profile_avatar',
    module: 'profiles',
    policy: {
      revision: 2,
      allowed_types: ['image/jpeg', 'image/png'],
      max_size: 4 * MiB,
    },
    limits: {
      allowed_types: ['image/jpeg', 'image/png', 'image/webp'],
      max_size: 8 * MiB,
    },
  };
  let outcome = 'uncertain_once';
  const writes = [];

  await page.route('**/api/v1/media/admin/upload-purposes', (route) => {
    if (outcome === 'denied') return route.fulfill({ status: 403, json: { code: 'media_permission_denied' } });
    return route.fulfill({ json: { items: [avatar] } });
  });
  await page.route('**/api/v1/media/admin/upload-purposes/profile_avatar', (route) => {
    expect(route.request().method()).toBe('PUT');
    const body = route.request().postDataJSON();
    writes.push({
      body,
      key: route.request().headers()['idempotency-key'],
      csrf: route.request().headers()['x-csrf-token'],
    });
    if (outcome === 'uncertain_once') {
      outcome = 'success';
      avatar = { ...avatar, policy: { ...body, revision: avatar.policy.revision + 1 } };
      return route.abort('failed');
    }
    if (outcome === 'conflict') {
      avatar = { ...avatar, policy: { ...avatar.policy, revision: 5, max_size: 2 * MiB } };
      return route.fulfill({ status: 409, json: { code: 'media_conflict' } });
    }
    if (outcome === 'denied') {
      return route.fulfill({ status: 403, json: { code: 'media_permission_denied' } });
    }
    return route.fulfill({ json: avatar });
  });

  await page.goto(`${base}/system/media-quotas?lang=${locale}`);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  const card = page.getByTestId('media-purpose-policy');
  await expect(card.getByRole('heading', { name: m.title, exact: true })).toBeVisible();
  const form = card.getByRole('form', { name: m.title, exact: true });
  const size = form.getByLabel(m.maxSize, { exact: true });
  const save = form.getByRole('button', { name: common.save, exact: true });

  await expect(size).toHaveValue('4');
  await expect(save).toBeDisabled();
  await expect(form.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);

  await size.fill('9');
  await expect(size).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();

  await size.fill('3.5');
  await form.getByLabel(m.allowedTypes, { exact: true }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText('WebP', { exact: true }).click();
  await size.focus();
  await expect(save).toBeEnabled();
  await save.click();

  await form.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(form.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual({
    body: {
      revision: 2,
      allowed_types: ['image/jpeg', 'image/png', 'image/webp'],
      max_size: 3.5 * MiB,
    },
    key: expect.any(String),
    csrf: 'a'.repeat(43),
  });
  expect(writes[1]).toEqual(writes[0]);

  await expect.poll(() => form.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= -1 && bounds.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);

  outcome = 'conflict';
  await size.fill('5');
  await save.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(save).toBeDisabled();
  await form.getByRole('button', { name: m.reloadCurrent, exact: true }).click();
  await expect(size).toHaveValue('2');
  await expect(save).toBeDisabled();

  outcome = 'denied';
  await size.fill('1');
  await save.click();
  await expect(page.getByRole('spinbutton')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeVisible();
  expect(errors).toEqual([]);
});
