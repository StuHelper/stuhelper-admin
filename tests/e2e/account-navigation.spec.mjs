import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = info => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
const base = 'http://127.0.0.1:18786';
const issuer = 'https://id.example.invalid';
const subject = 'user-7';
const principalKey = `${Buffer.from(issuer).toString('base64url')}:${Buffer.from(subject).toString('base64url')}`;
const user = { account: principalKey, nickname: 'Synthetic Student', short_id: 'st72' };

async function fits(page, info) {
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr',
  );
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function directory(page) {
  await schoolSession(page);
  await page.route('**/api/v1/information-query/users/search', route =>
    route.fulfill({ json: { items: [user], has_more: false } }),
  );
}

async function findUser(page, info, all) {
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  const input = page.getByRole('searchbox', { name: all.userSearch.query });
  await input.fill(user.short_id);
  await input.press('Enter');
  await expect(page.getByText(user.nickname, { exact: true })).toBeVisible();
}

test('lookup jumps to the selected user in billing without URL query params or exposed account keys', async ({ page }, info) => {
  const all = catalogue(info);
  const accountReads = [];
  await directory(page);
  await page.route('**/api/v1/billing/admin/accounts**', route => {
    accountReads.push(new URL(route.request().url()).searchParams);
    return route.fulfill({ json: {
      target: { issuer, subject },
      rewards: { items: [], next: '' },
      wallet: {
        permanent_points: 100, expiring_points: 0, expiring_soon_points: 0, points: 100,
        ivory_minor: 0, frozen_ivory_minor: 0, debt_points: 0, frozen: false,
      },
      orders: { items: [], next: '' },
      ledger: { items: [], next: '' },
    } });
  });

  await findUser(page, info, all);
  await page.getByRole('button', { name: all.accountJump.toBilling, exact: true }).click();
  await expect(page).toHaveURL(`${base}/billing/accounts`);
  await expect(page.getByText(user.nickname, { exact: true })).toBeVisible();
  await expect(page.getByText(principalKey, { exact: true })).toHaveCount(0);
  await expect(page.locator('#billing-issuer, #billing-subject')).toHaveCount(0);
  await expect.poll(() => accountReads.length).toBe(1);
  expect(accountReads[0].get('issuer')).toBe(issuer);
  expect(accountReads[0].get('subject')).toBe(subject);
  await fits(page, info);
});

test('handoff uses authorized page destinations and requires confirmation for session logout', async ({ page }, info) => {
  const all = catalogue(info);
  await directory(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['information-query.query'] },
  }));
  await page.route('**/api/v1/admin/session-policy', route => route.fulfill({
    json: { interval_minutes: 30, grace_minutes: 30, version: 1 },
  }));

  await findUser(page, info, all);
  await expect(page.getByRole('button', { name: all.accountJump.toQqBinding, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: all.accountJump.toSessions, exact: true }).click();
  await expect(page).toHaveURL(`${base}/system/sessions`);
  await expect(page.getByText(user.nickname, { exact: true })).toBeVisible();
  await expect(page.getByText(principalKey, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: all.sessionPolicy.confirm })).not.toBeChecked();
  await expect(page.getByRole('button', { name: all.sessionPolicy.force, exact: true })).toBeDisabled();
  await fits(page, info);
});
