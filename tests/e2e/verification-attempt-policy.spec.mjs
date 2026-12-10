import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:' + (process.env.STUHELPER_PREVIEW_PORT ?? '18786');
const csrf = 'a'.repeat(43);
const endpoint = '**/api/v1/admin/verification/attempt-policy';
const deploymentCeiling = { account_attempts_per_hour: 10, account_attempts_per_day: 30, ip_attempts_per_hour: 60 };
const initial = { revision: 1, limits: { ...deploymentCeiling }, deployment_ceiling: deploymentCeiling };
const unavailable = { status: 403, json: { code: 'forbidden' } };
const school = {
  id: 'school', name: 'Demo University', enabled: true, methods: ['manual_material_review'],
  notice_version: 'v1', opening_date: '2026-09-01', newcomer_days: 90, email_domain: '',
  material_types: ['student_card'], revision: 1,
};

function language(locale, file) {
  return JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8'))[file];
}

async function selectSettings(page, localeText) {
  await expect(page.getByText(localeText.verification.noApplications, { exact: true })).toBeVisible();
  const tab = page.getByRole('tab', { name: localeText.verification.tabs.configuration, exact: true });
  await expect(tab).toHaveAttribute('aria-disabled', 'false');
  await tab.press('Enter');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function openSettings(page, locale, global = true) {
  await schoolSession(page, 'school', global);
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: csrf }]);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: ['verification.admin'] } }));
  await page.route('**/api/v1/session/admin/navigation', route => route.fulfill({ json: { all: global, paths: ['/verification'] } }));
  await page.route('**/api/v1/catalog/admin/schools/school/teacher-sites/**', route => route.fulfill(unavailable));
  await page.route('**/api/v1/admin/legal/documents?**', route => route.fulfill({ status: 403, json: {} }));
  await page.route('**/api/v1/admin/verification/access', route => route.fulfill({ json: { allowed: true } }));
  await page.route('**/api/v1/verification/schools?**', route => route.fulfill({ json: [school] }));
  await page.route('**/api/v1/admin/verification/schools/school/applications?**', route => route.fulfill({ json: [] }));
  await page.route('**/api/v1/admin/verification/schools/school', route => route.fulfill({ json: school }));
  const l = language(locale, 'page');
  const policy = language(locale, 'verificationAttemptPolicy');
  await page.goto(`${base}/verification?lang=${locale}`);
  await selectSettings(page, l);
  return { l, policy, card: page.getByRole('region', { name: policy.title }) };
}

function attempt(request) {
  const headers = request.headers();
  expect(request.method()).toBe('PUT');
  expect(headers['idempotency-key']).toBeTruthy();
  expect(headers['x-csrf-token'] === csrf).toBe(true);
  return { body: request.postDataJSON(), key: headers['idempotency-key'] };
}

test('verification attempt settings show deployment limits and compare concurrent changes before saving', async ({ page }, info) => {
  let settings = initial;
  const writes = [];
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: settings });
    const write = attempt(route.request());
    writes.push(write);
    if (writes.length === 1) {
      settings = { ...settings, revision: 2, limits: { ...settings.limits, account_attempts_per_day: 24 } };
      return route.fulfill({ status: 409, json: { code: 'conflict' } });
    }
    settings = { ...settings, revision: 3, limits: write.body.limits };
    return route.fulfill({ json: settings });
  });
  const locale = info.project.metadata.locale;
  const { l, policy, card } = await openSettings(page, locale);
  const hourly = card.getByLabel(policy.account_attempts_per_hour, { exact: true });
  const daily = card.getByLabel(policy.account_attempts_per_day, { exact: true });
  const source = card.getByLabel(policy.ip_attempts_per_hour, { exact: true });
  const save = card.getByRole('button', { name: l.common.save, exact: true });
  await expect(hourly).toHaveValue('10');
  const max = new Intl.NumberFormat(locale).format(10);
  await expect(card.getByText(policy.deploymentCeiling.replace('{limit}', max), { exact: true })).toBeVisible();
  await expect(daily).toHaveValue('30');
  await expect(source).toHaveValue('60');
  await expect(save).toBeDisabled();
  await hourly.fill('');
  await expect(save).toBeDisabled();
  await hourly.fill('11');
  await expect(save).toBeDisabled();
  await hourly.fill('7');
  await save.click();
  await expect(card.getByRole('alert')).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(hourly).toHaveValue('7');
  expect(writes[0].body).toEqual({ revision: 1, limits: { ...deploymentCeiling, account_attempts_per_hour: 7 } });
  await card.getByRole('button', { name: l.common.reloadCompare, exact: true }).click();
  await expect(card.getByText(l.common.compareNotice, { exact: true })).toBeVisible();
  await expect(hourly).toHaveValue('7');
  await expect(daily).toHaveValue('24');
  await save.click();
  await expect(card.getByRole('status')).toContainText(l.common.saved);
  expect(writes[1].body).toEqual({ revision: 2, limits: { ...deploymentCeiling, account_attempts_per_hour: 7, account_attempts_per_day: 24 } });
  expect(writes[1].key).not.toBe(writes[0].key);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  await expect.poll(() => card.evaluate(el => {
    const { left, right } = el.getBoundingClientRect();
    return left >= -1 && right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
  })).toBe(true);
});

test('verification attempt settings hide the global policy without authorization and clear it after revocation', async ({ page }, info) => {
  let denied = true;
  await page.route(endpoint, route => denied ? route.fulfill(unavailable) : route.fulfill({ json: initial }));
  const locale = info.project.metadata.locale;
  const refused = page.waitForResponse(response => response.url().endsWith('/attempt-policy') && response.status() === 403);
  const { card, l, policy } = await openSettings(page, locale, false);
  await refused;
  await expect(card).toHaveCount(0);
  await expect(page.getByLabel(l.verification.schoolName, { exact: true })).toHaveValue(school.name);
  denied = false;
  await page.reload();
  const configTab = page.getByRole('tab', { name: l.verification.tabs.configuration, exact: true });
  await expect(configTab).toHaveAttribute('aria-selected', 'true');
  const source = card.getByLabel(policy.ip_attempts_per_hour, { exact: true });
  await expect(source).toHaveValue('60');
  await source.fill('30');
  denied = true;
  await card.getByRole('button', { name: l.common.save, exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByLabel(l.verification.schoolName, { exact: true })).toHaveValue(school.name);
});

test('verification attempt settings retry the original update after a lost response', async ({ page }, info) => {
  const writes = [];
  const receipt = { ...initial, revision: 2, limits: { ...initial.limits, ip_attempts_per_hour: 40 } };
  const subsequent = { ...receipt, revision: 3, limits: { ...receipt.limits, ip_attempts_per_hour: 32 } };
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: writes.length > 0 ? subsequent : initial });
    const write = attempt(route.request());
    writes.push(write);
    if (writes.length === 1) return route.abort('failed');
    return route.fulfill({ json: receipt });
  });
  const { card, l, policy } = await openSettings(page, info.project.metadata.locale);
  const source = card.getByLabel(policy.ip_attempts_per_hour, { exact: true });
  await expect(source).toHaveValue('60');
  await source.fill('40');
  const save = card.getByRole('button', { name: l.common.save, exact: true });
  await save.click();
  await expect(source).toBeDisabled();
  await expect(save).toBeDisabled();
  await card.getByRole('button', { name: l.common.retryOriginal, exact: true }).click();
  await expect(card.getByRole('status')).toContainText(l.common.saved);
  expect(writes).toEqual([writes[0], writes[0]]);
  expect(writes[0].body).toEqual({ revision: 1, limits: receipt.limits });
  await expect(source).toHaveValue('32');
  await expect(save).toBeDisabled();
});
