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
  const text=JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`,'utf8')).sessionPolicy;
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
  const people = JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`,'utf8')).userSearch;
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
