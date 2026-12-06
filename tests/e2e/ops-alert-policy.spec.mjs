import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');

test('publishes ops alert cooldown and tracks executor receipts with retry, conflict reload and revocation', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const fromLocale = (name) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${name}.json`, 'utf8'));
  const m = fromLocale('opsAlertPolicy');
  const { common } = fromLocale('page');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text());
  });

  await schoolSession(page, 'school', false);
  await page.route('**/api/v1/session/admin/navigation', (route) => route.fulfill({
    json: { all: false, paths: ['/system/operations'] },
  }));
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({ json: { items: [] } }));
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: 'a'.repeat(43) }]);
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['platform.ops-alert-policy.manage'] },
  }));

  let state = {
    policy: { revision: 0 },
    executors: [{ executor: 'ops-txy', applied_revision: 0 }],
  };
  let outcome = 'uncertain_once';
  const writes = [];

  await page.route('**/api/v1/platform/admin/ops-alert-policy', (route) => {
    if (route.request().method() === 'GET') {
      if (outcome === 'denied') return route.fulfill({ status: 403, json: { code: 'forbidden' } });
      return route.fulfill({ json: state });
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
      state = {
        policy: { revision: 1, cooldown_seconds: body.cooldown_seconds },
        executors: [{ executor: 'ops-txy', applied_revision: 1, reported_at: '2026-12-05T12:00:00Z' }],
      };
      return route.abort('failed');
    }
    if (outcome === 'conflict') {
      state = {
        policy: { revision: 4, cooldown_seconds: 1800 },
        executors: [{ executor: 'ops-txy', applied_revision: 4, reported_at: '2026-12-05T12:05:00Z' }],
      };
      return route.fulfill({ status: 409, json: { code: 'conflict' } });
    }
    if (outcome === 'denied') {
      return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    }
    return route.fulfill({ json: state.policy });
  });

  await page.goto(`${base}/system/operations?lang=${locale}`);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  const card = page.getByTestId('ops-alert-policy');
  await expect(card.getByRole('heading', { name: m.title, exact: true })).toBeVisible();
  await expect(card.getByText(m.unpublished, { exact: true })).toBeVisible();
  await expect(card.getByText('ops-txy', { exact: true })).toBeVisible();
  await expect(card.getByText(m.states.unreported, { exact: true })).toBeVisible();

  const form = card.getByRole('form', { name: m.title, exact: true });
  const input = form.getByLabel(m.cooldownSeconds, { exact: true });
  const save = form.getByRole('button', { name: common.save, exact: true });
  await expect(save).toBeDisabled();
  await expect(form.locator('[name="reason"], [name="scope"], [name="revision"]')).toHaveCount(0);

  await input.fill('59');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();
  await input.fill('86401');
  await expect(save).toBeDisabled();

  await input.fill('900');
  await expect(save).toBeEnabled();
  await save.click();

  await form.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(form.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual({
    body: { revision: 0, cooldown_seconds: 900 },
    key: expect.any(String),
    csrf: 'a'.repeat(43),
  });
  expect(writes[1]).toEqual(writes[0]);

  await card.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(card.getByText(m.states.applied, { exact: true })).toBeVisible();

  await expect.poll(() => card.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= -1 && bounds.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth;
  })).toBe(true);

  outcome = 'conflict';
  await input.fill('1200');
  await save.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(save).toBeDisabled();
  await form.getByRole('button', { name: m.reloadCurrent, exact: true }).click();
  await expect(input).toHaveValue('1800');
  await expect(save).toBeDisabled();

  outcome = 'denied';
  await input.fill('600');
  await save.click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
