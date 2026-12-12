import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';
test.beforeEach(async ({page})=>{await schoolSession(page)});

const base = 'http://127.0.0.1:18786';

test('session settings preserve edits on conflict and revoke only the confirmed subject', async ({ page }, info) => {
  const sessionId = randomUUID();
  const csrf = randomUUID();
  await page.context().addCookies([
    { url: base, name: 'stuhelper_session', value: sessionId, httpOnly: true },
    { url: base, name: 'stuhelper_csrf', value: csrf },
  ]);
  async function checkSession(request) {
    const headers = await request.allHeaders();
    expect(headers.cookie?.split('; ').includes(`stuhelper_session=${sessionId}`)).toBe(true);
    if (request.method() !== 'GET') {
      expect(headers.origin).toBe(base);
      expect(headers['x-csrf-token'] === csrf).toBe(true);
    }
  }
  const writes = [];
  let conflict = true;
  let version = 1;
  let latestGrace = 30;
  await page.route('**/api/v1/admin/session-policy', async route => {
    await checkSession(route.request());
    if (route.request().method() === 'GET') return route.fulfill({ json: { interval_minutes: 30, grace_minutes: latestGrace, version } });
    writes.push(route.request().postDataJSON());
    if (conflict) return route.fulfill({ status: 409, json: { code: 'session_policy_conflict' } });
    version += 1;
    return route.fulfill({ json: { interval_minutes: writes.at(-1).interval_minutes, grace_minutes: writes.at(-1).grace_minutes, version } });
  });
  const revocations = [];
  await page.route('**/api/v1/admin/sessions/revoke', async route => { await checkSession(route.request()); revocations.push(route.request().postDataJSON()); return route.fulfill({ json: { success: true } }); });
  await page.goto(`${base}/system/sessions?lang=${info.project.metadata.locale}`);
  const interval = page.locator('#session-review');
  await expect(interval).toHaveValue('30');
  await interval.fill('15');
  await page.locator('#session-grace').fill('0');
  // Native labels, focus and form submission work with the keyboard.
  await page.locator('#session-grace').press('Tab');
  await expect(page.locator('form').first().locator('button[type="submit"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(interval).toHaveValue('15');
  await expect(page.locator('#session-grace')).toHaveValue('0');
  expect(writes).toEqual([{ interval_minutes: 15, grace_minutes: 0, expected_version: 1 }]);
  const text=JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page.sessionPolicy;
  version = 2;
  latestGrace = 40;
  await page.getByRole('alert').getByRole('button').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(interval).toHaveValue('15');
  await expect(page.locator('#session-grace')).toHaveValue('0');
  const comparison = page.getByRole('status').filter({ hasText: text.currentPolicy });
  await expect(comparison).toContainText(new Intl.NumberFormat(info.project.metadata.locale).format(40));
  conflict = false;
  await page.locator('form').first().locator('button[type="submit"]').click();
  await expect(page.getByRole('status').filter({ hasText: text.saved })).toBeVisible();
  expect(writes.at(-1)).toEqual({ interval_minutes: 15, grace_minutes: 0, expected_version: 2 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  const people = JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page.userSearch;
  await page.route('**/api/v1/information-query/users/search', route => {
    const { query } = route.request().postDataJSON();
    const account = `${Buffer.from('https://id.example').toString('base64url')}:${Buffer.from(query).toString('base64url')}`;
    return route.fulfill({ json: { items: [{ account, nickname: query, short_id: '' }], has_more: false } });
  });
  const pick = async term => {
    const input = page.locator('#session-subject');
    await input.fill(term);
    await input.press('Enter');
    await page.getByRole('button', { name: people.select, exact: true }).click();
  };
  await pick('synthetic-subject');
  const revoke = page.locator('form').last().locator('button[type="submit"]');
  await expect(revoke).toBeDisabled();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: people.change, exact: true }).click();
  await pick('synthetic-other-subject');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(revoke).toBeDisabled();
  await page.getByRole('checkbox').check();
  await revoke.click();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(revocations).toEqual([{ subject: 'synthetic-other-subject' }]);
  if(info.project.metadata.locale==='ar-EG')await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('session settings show a retryable outage without losing input', async ({ page }, info) => {
  let unavailable = false;
  await page.route('**/api/v1/admin/session-policy', route => unavailable ? route.fulfill({ status: 503, json: { code: 'unavailable' } }) : route.fulfill({ json: { interval_minutes: 30, grace_minutes: 30, version: 1 } }));
  await page.goto(`${base}/system/sessions?lang=${info.project.metadata.locale}`);
  await expect(page.locator('#session-review')).toHaveValue('30');
  await page.locator('#session-review').fill('20');
  unavailable = true;
  await page.locator('form').first().locator('button[type="submit"]').click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page.locator('#session-review')).toHaveValue('20');
});

test('phone policy preserves edits and honors the current deployment limits', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8')).page.phoneAdmission;
  const csrf = randomUUID();
  await page.context().addCookies([{ url: base, name: 'stuhelper_csrf', value: csrf }]);
  const limits = { reauthenticate_seconds: 600, number_interval_seconds: 60, number_hourly: 5, account_hourly: 10, global_hourly: 100 };
  const writes = [];
  let effective = { ...limits };
  let version = 0;
  let authorized = true;
  await page.route('**/api/v1/admin/legal/documents?**', route => route.fulfill({
    status: 403, json: { code: 'forbidden' },
  }));
  await page.route('**/api/v1/admin/session-policy', route => route.fulfill({
    json: { interval_minutes: 30, grace_minutes: 30, version: 1 },
  }));
  await page.route('**/api/v1/admin/phone-admission-policy', async route => {
    if (!authorized) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    const request = route.request();
    if (request.method() === 'PUT') {
      const headers = await request.allHeaders();
      expect(headers.origin).toBe(base);
      expect(headers['x-csrf-token']).toBe(csrf);
      expect(headers['idempotency-key']).toBeTruthy();
      const body = request.postDataJSON();
      writes.push(body);
      if (writes.length === 1) {
        effective = { ...effective, account_hourly: 9, global_hourly: 90 };
        version++;
        return route.fulfill({ status: 409, json: { code: 'session_policy_conflict' } });
      }
      expect(body.expected_version).toBe(version);
      effective = body.settings;
      version++;
    }
    return route.fulfill({ json: { effective, deployment_limits: limits, version } });
  });
  await page.goto(`${base}/system/sessions?lang=${locale}`);
  await page.getByRole('button', { name: labels.open, exact: true }).click();
  const form = page.locator('#phone-admission-form');
  const accountLimit = form.getByLabel(labels.account, { exact: true });
  const save = form.getByRole('button', { name: labels.save, exact: true });
  await expect(accountLimit).toHaveValue('10');
  await expect(accountLimit).toHaveAttribute('aria-valuemax', '10');
  await expect(form.getByLabel(labels.cooldown, { exact: true })).toHaveAttribute('aria-valuemin', '60');
  await expect(save).toBeDisabled();
  await accountLimit.fill('11');
  await accountLimit.blur();
  await expect(accountLimit).toHaveValue('11');
  await expect(save).toBeDisabled();
  await accountLimit.fill('8');
  await save.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await form.getByRole('alert').getByRole('button').click();
  await expect(accountLimit).toHaveValue('8');
  await expect(form.getByLabel(labels.site, { exact: true })).toHaveValue('90');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(form.getByText(labels.saved, { exact: true })).toBeVisible();
  expect(writes).toEqual([
    { settings: { ...limits, account_hourly: 8 }, expected_version: 0 },
    { settings: { ...limits, account_hourly: 8, global_hourly: 90 }, expected_version: 1 },
  ]);
  if (locale === 'ar-EG') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  authorized = false;
  await accountLimit.fill('7');
  await save.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(accountLimit).toHaveCount(0);
});
