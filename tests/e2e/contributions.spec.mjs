import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = process.env.STUHELPER_CONTRIB_PREVIEW ?? 'http://127.0.0.1:18786';
function watch(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text()); });
  return errors;
}
async function fits(page, info) {
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
const example = JSON.parse(fs.readFileSync('tests/fixtures/contribution.example.json', 'utf8'));

test('operator retry preserves conditions, retains uncertain request and clears revoked inventory', async ({ page }, info) => {
  const all = catalogue(info); const m = all.contribution; const c = all.common; const errors = watch(page); const requests = [];
  const item = example.page.items[0];
  let reject = false;
  await page.route('**/api/v1/storage-contributions**', async (route) => {
    if (reject) return route.fulfill({ status: 403, json: { code: 'denied' } });
    if (route.request().method() === 'POST') {
      requests.push({ body: route.request().postDataJSON(), key: route.request().headers()['idempotency-key'] });
      if (requests.length === 1) return route.abort();
      return route.fulfill({ status: 202, json: { ...item, revision: 2, state: 'pending' } });
    }
    const reason = requests.length > 1 ? 'capacity_read_failed' : 'authorization_required';
    return route.fulfill({
      json: {
        ...example.page,
        items: [{
          ...item,
          state: 'blocked',
          reason,
          desired_state: 'exiting',
          exit_target_at: '2030-01-02T00:00:00Z',
          observation: { ...item.observation, observed_at: null },
        }],
      },
    });
  });
  await page.goto(`${base}/storage/contributions?lang=${info.project.metadata.locale}`);
  await expect(page.locator('article')).toContainText(m.reasons.authorization_required);
  await expect(page.getByText(m.observedLabel, { exact: true })).toHaveCount(0);
  await fits(page, info);
  await page.getByRole('button', { name: m.actions.retry, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText(m.adminHint);
  await page.getByRole('button', { name: c.confirm, exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText(c.uncertain);
  await page.getByRole('button', { name: c.retryOriginal, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('article')).toContainText(m.reasons.capacity_read_failed);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0].body).toEqual({ revision: 1 });
  const next = page.waitForRequest((request) => request.method() === 'GET' && new URL(request.url()).searchParams.get('after') === 'fixture-next');
  await page.getByRole('button', { name: c.next, exact: true }).click();
  await next;
  await expect(page.locator('article')).toHaveCount(1);
  expect(errors).toEqual([]);
  reject = true;
  await page.getByRole('button', { name: c.refresh, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(all.errors.forbidden);
  await expect(page.locator('article')).toHaveCount(0);
});

test('operator login boundary recovers to an empty page', async ({ page }, info) => {
  const all = catalogue(info); const c = all.common;
  let allowed = false;
  await page.route('**/api/v1/storage-contributions**', (route) => (allowed ? route.fulfill({ json: { items: [], next_cursor: '' } }) : route.fulfill({ status: 401, json: { code: 'authentication_required' } })));
  await page.goto(`${base}/storage/contributions?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('alert')).toContainText(all.errors.unauthenticated);
  await expect(page.locator('article')).toHaveCount(0);
  allowed = true;
  await page.getByRole('button', { name: c.refresh, exact: true }).click();
  await expect(page.getByText(c.empty, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: c.next, exact: true })).toHaveCount(0);
});

test('an operator publishes the live contribution policy without a manual reason', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8')).contributionPolicy;
  const common = catalogue(info).common;
  const errors = watch(page);
  const requests = [];
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['contributions.policy.manage'] },
  }));
  await page.route('**/api/v1/storage-contributions/operations?*', (route) => route.fulfill({
    json: { items: [], next_cursor: '' },
  }));
  const settings = {
    adapters: ['bhpan'], min_bytes: 1_073_741_824, max_bytes: 1_099_511_627_776,
    min_term_seconds: 3600, max_term_seconds: 86_400, exit_target_seconds: 7200,
    max_per_owner: 4, renewal_notice_seconds: 604_800,
  };
  await page.route('**/api/v1/storage-contributions/admin/policy**', async (route) => {
    if (route.request().method() === 'GET') {
      expect(new URL(route.request().url()).searchParams.get('include')).toBe('renewal_notice');
      return route.fulfill({ json: { current: { revision: 0, settings }, registered_adapters: ['bhpan'], max_per_owner_ceiling: 10 } });
    }
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { revision: 1, settings: requests.at(-1).settings } });
  });
  await page.goto(`${base}/storage/contributions?lang=${locale}`);
  const card = page.locator('#policy');
  await expect(card).toBeVisible();
  await expect(card).toContainText(labels.title);
  await expect(card.locator('#contribution-policy-owner-limit')).toHaveValue('4');
  for (const field of ['minBytes', 'maxBytes', 'minTerm', 'maxTerm', 'exitTarget', 'renewalNotice']) {
    const amount = card.locator(`#contribution-policy-${field}`);
    await expect(amount).toBeVisible();
    const bounds = await amount.boundingBox();
    expect(bounds?.width).toBeGreaterThan(72);
  }
  await card.locator('#contribution-policy-owner-limit').fill('3');
  await expect(card.locator('#contribution-policy-renewalNotice')).toHaveValue('7');
  await card.locator('#contribution-policy-renewalNotice').fill('5');
  await card.getByRole('button', { name: common.save, exact: true }).click();
  await expect(card.getByRole('status').filter({ hasText: common.saved })).toBeVisible();
  expect(requests).toEqual([{ expected_revision: 0, settings: { ...settings, max_per_owner: 3, renewal_notice_seconds: 432_000 } }]);
  await fits(page, info);
  expect(errors).toEqual([]);
  if (process.env.STUHELPER_CONTRIB_SCREENSHOTS && ['ar-EG', 'zh-CN'].includes(locale)) {
    await card.screenshot({ path: `${process.env.STUHELPER_CONTRIB_SCREENSHOTS}/${info.project.name}.png` });
  }
});

test('platform contribution retry clears inventory on real 403 even after header school switch', async ({ page }, info) => {
  const all = catalogue(info);
  const m = all.contribution;
  const c = all.common;
  const item = example.page.items[0];
  let releaseRetry;

  await page.route('**/api/v1/storage-contributions**', async (route) => {
    if (route.request().method() === 'POST') {
      await new Promise((resolve) => { releaseRetry = resolve; });
      return route.fulfill({ status: 403, json: { code: 'denied' } });
    }
    return route.fulfill({
      json: {
        ...example.page,
        items: [{
          ...item,
          state: 'blocked',
          reason: 'authorization_required',
          desired_state: 'exiting',
          exit_target_at: '2030-01-02T00:00:00Z',
          observation: { ...item.observation, observed_at: null },
        }],
      },
    });
  });

  await page.goto(`${base}/storage/contributions?lang=${info.project.metadata.locale}&school=school-a`);
  await expect(page.locator('article')).toContainText(m.reasons.authorization_required);
  await page.getByRole('button', { name: m.actions.retry, exact: true }).click();
  await page.getByRole('button', { name: c.confirm, exact: true }).click();
  await expect.poll(() => typeof releaseRetry).toBe('function');

  // Switch header school while the platform-wide contribution retry is in flight.
  await page.evaluate(() => {
    const next = new URL(window.location.href);
    next.searchParams.set('school', 'school-b');
    window.history.pushState({}, '', next.toString());
    window.dispatchEvent(new PopStateEvent('popstate'));
  });

  releaseRetry();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('article')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText(all.errors.forbidden);
  await expect(page.getByRole('button', { name: c.retryOriginal, exact: true })).toHaveCount(0);
});
