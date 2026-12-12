import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const path = '/api/v1/guard/admin/reading-cases';
const stamp = '2026-11-30T03:00:00Z';
const fixture = {
  id: 'fixture-case',
  revision: 2,
  stage: 'appealed',
  restriction: { state: 'temporary', until: stamp },
  created_at: stamp,
  updated_at: stamp,
  allowed_actions: ['uphold', 'lift', 'permanent'],
  evidence: [{ window: stamp, signal: 'unusual_detail_coverage', coverage: 60 }],
  appeal: { id: 'fixture-appeal', message: 'Fixture: please review', submitted_at: stamp },
  audit: [{ action: 'automatic', at: stamp }],
};

const messages = (info) => JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page.readingCases;

test.beforeEach(async ({ page }) => {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({
    status: 403, json: { code: 'forbidden' },
  }));
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['guard.evidence.read', 'guard.cases.decide'] },
  }));
});

test('confirms permanent restriction and reuses the original key after uncertainty', async ({ page }, info) => {
  const text = messages(info);
  const keys = [];
  let current = fixture;
  await page.route(`**${path}**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST') {
      keys.push(request.headers()['idempotency-key']);
      expect(request.postDataJSON()).toEqual({ action: 'permanent', expected_revision: 2 });
      if (keys.length === 1) return route.fulfill({ status: 503, json: { code: 'unavailable' } });
      current = {
        ...current, stage: 'resolved', revision: 3,
        allowed_actions: ['lift'], restriction: { state: 'permanent' },
        audit: [{ action: 'permanent', actor: 'fixture-admin', at: stamp }],
      };
      return route.fulfill({ json: current });
    }
    if (url.pathname === path) {
      const wantResolved = url.searchParams.get('stage') === 'resolved';
      return route.fulfill({ json: { items: (current.stage === 'resolved') === wantResolved ? [current] : [] } });
    }
    return route.fulfill({ json: current });
  });

  const locale = info.project.metadata.locale;
  await page.goto(`${base}/moderation/reading-cases?lang=${locale}`);
  await expect(page.getByRole('combobox', { name: text.queueFilter, exact: true })).toBeVisible();
  const card = page.getByRole('button').filter({ hasText: fixture.id });
  await card.focus();
  await card.press('Enter');
  await expect(page.getByRole('heading', { name: fixture.id })).toBeFocused();
  await expect(page.getByText(fixture.appeal.message)).toBeVisible();
  await expect(page.getByRole('heading', { name: text.evidence })).toBeVisible();
  await page.getByRole('combobox', { name: text.decision }).click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(text.action.permanent, { exact: true }).click();
  const submit = page.getByRole('button', { name: text.save, exact: true });
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox', { name: text.confirmPermanent }).check();
  await submit.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: text.retryDecision, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: text.saved })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  await expect(page.getByText(text.state.permanent, { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('clears private details when case access is revoked', async ({ page }, info) => {
  const text = messages(info);
  let denied = false;
  await page.route(`**${path}**`, (route) => {
    if (denied) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    const value = { ...fixture, allowed_actions: [] };
    return route.fulfill({ json: new URL(route.request().url()).pathname === path ? { items: [value] } : value });
  });
  await page.goto(`${base}/moderation/reading-cases?lang=${info.project.metadata.locale}`);
  await page.getByRole('button').filter({ hasText: fixture.id }).click();
  await expect(page.getByText(fixture.appeal.message)).toBeVisible();
  await expect(page.getByRole('combobox', { name: text.decision })).toHaveCount(0);
  denied = true;
  await page.getByRole('button', { name: text.refresh, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText(fixture.appeal.message)).toHaveCount(0);
});

test('a decision-only reviewer can decide a case without receiving technical evidence', async ({ page }, info) => {
  const text = messages(info);
  const { evidence, ...redacted } = { ...fixture, allowed_actions: ['uphold', 'lift'] };
  await page.route(`**${path}**`, (route) => route.fulfill({ json: new URL(route.request().url()).pathname === path
    ? { items: [redacted] }
    : redacted,
  }));
  await page.goto(`${base}/moderation/reading-cases?lang=${info.project.metadata.locale}`);
  await page.getByRole('button').filter({ hasText: fixture.id }).click();
  await expect(page.getByRole('combobox', { name: text.decision })).toBeVisible();
  await expect(page.getByRole('heading', { name: text.evidence })).toHaveCount(0);
  await expect(page.getByText(fixture.appeal.message)).toBeVisible();
});

test('filters reading cases by a selected user without showing their internal account key', async ({ page }, info) => {
  const { userSearch } = JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
  const target = { account: 'fixture-key', nickname: 'Synthetic Student', short_id: 'st42' };
  const searches = [];
  await page.route('**/api/v1/information-query/users/search', async route => {
    expect(route.request().postDataJSON()).toEqual({ query: 'st42', mode: 'selector' });
    await route.fulfill({ json: { items: [target], has_more: false } });
  });
  await page.route(`**${path}**`, async route => {
    const query = new URL(route.request().url()).searchParams;
    searches.push(query.get('subject'));
    await route.fulfill({ json: { items: [] } });
  });
  await page.goto(`${base}/moderation/reading-cases?lang=${info.project.metadata.locale}`);
  const input = page.getByRole('searchbox', { name: userSearch.query });
  await input.fill('st42');
  await input.press('Enter');
  await page.getByRole('button', { name: userSearch.select, exact: true }).click();
  await expect(page.getByText(target.nickname, { exact: true })).toBeVisible();
  await expect(page.getByText(target.account, { exact: true })).toHaveCount(0);
  await expect.poll(() => searches.at(-1)).toBe(target.account);
  expect(new URL(page.url()).searchParams.has("principal")).toBe(false);
  expect(page.url()).not.toContain(target.account);
});
