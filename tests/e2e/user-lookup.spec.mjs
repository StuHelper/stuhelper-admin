import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:18786';
const account = 'aHR0cHM6Ly9pZC5leGFtcGxl:c3ludGhldGljLXN1YmplY3Q';
const endpoint = '**/api/v1/information-query/users/search';
const user = {
  account,
  nickname: 'Synthetic Student',
  short_id: 'st2041',
  school: 'Synthetic School',
  qq: '12****89',
  qq_bound: true,
  verification_status: 'verified',
};

function messages(info) {
  return JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
}

test('finds a user from one search box with no scope or reason and hides the internal account key', async ({ page }, info) => {
  const { userSearch } = messages(info);
  const reads = [];
  await page.route(endpoint, async (route) => {
    reads.push(route.request().postDataJSON());
    await route.fulfill({ json: { items: [user], has_more: false } });
  });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  const input = page.getByRole('searchbox', { name: userSearch.query });
  await input.fill('123456789');
  await input.press('Enter');
  await expect(page.getByText(user.nickname, { exact: true })).toBeVisible();
  await expect(page.getByText(user.short_id, { exact: true })).toBeVisible();
  await expect(page.getByText(user.qq, { exact: true })).toBeVisible();
  await expect(page.getByText(account, { exact: true })).toHaveCount(0);
  await expect(page.locator('#lookup-school, #lookup-purpose, #lookup-ticket')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(reads).toEqual([{ query: '123456789' }]);
});

test('clears previous user results when the server denies the next lookup', async ({ page }, info) => {
  const { errors, userSearch } = messages(info);
  await page.route(endpoint, async (route) => {
    await route.fulfill(route.request().postDataJSON().query === 'blocked'
      ? { status: 403, json: { code: 'forbidden' } }
      : { json: { items: [user], has_more: false } });
  });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  const input = page.getByRole('searchbox', { name: userSearch.query });
  await input.fill(user.short_id);
  await input.press('Enter');
  await expect(page.getByText(user.nickname, { exact: true })).toBeVisible();
  await input.fill('blocked');
  await input.press('Enter');
  await expect(page.getByText(errors.forbidden, { exact: true })).toBeVisible();
  await expect(page.getByText(user.nickname, { exact: true })).toHaveCount(0);
});

test('does not restore user results from a search replaced while it was pending', async ({ page }, info) => {
  const { userSearch } = messages(info);
  let releaseOld;
  let oldStarted;
  const gate = new Promise(resolve => { releaseOld = resolve; });
  const waiting = new Promise(resolve => { oldStarted = resolve; });
  await page.route(endpoint, async route => {
    const query = route.request().postDataJSON().query;
    if (query === 'older') {
      oldStarted();
      await gate;
      await route.fulfill({ json: { items: [user], has_more: false } }).catch(() => {});
    } else {
      await route.fulfill({ json: { items: [{ ...user, nickname: 'New Result' }], has_more: false } });
    }
  });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  const input = page.getByRole('searchbox', { name: userSearch.query });
  await input.fill('older');
  await input.press('Enter');
  await waiting;
  await input.fill('newer');
  await input.press('Enter');
  await expect(page.getByText('New Result', { exact: true })).toBeVisible();
  releaseOld();
  await expect(page.getByText(user.nickname, { exact: true })).toHaveCount(0);
});
