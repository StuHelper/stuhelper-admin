import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const policy = { grant_seconds: 0, token_seconds: 0, daily_quota: 0 };
const app = (values) => ({ id: 'app-1', name: 'Timetable widget', purpose: 'Shows the timetable.', redirect_uris: ['https://widget.example.invalid/cb'], requested_scopes: ['profile', 'schedule', 'qq_binding_details'], approved_scopes: [], client_type: 'confidential', state: 'pending', note: '', revision: 3, credential_revision: 0, policy, created_at: '2026-11-01T00:00:00Z', ...values });

// Open-platform administration following the contract; optionally the first review response is lost.
async function server(page, apps, { loseFirst = true } = {}) {
  const state = { apps, queries: [], reviews: [] };
  await page.route('**/api/v1/open-platform/admin/apps**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      const { pathname, searchParams } = new URL(request.url());
      const filter = searchParams.get('state');
      state.queries.push({ pathname, filter });
      const adminApp = ({ note: _note, ...application }) => ({ ...application, owner: 'synthetic-owner', active_grants: 0, updated_at: application.created_at });
      if (pathname.endsWith('/apps')) {
        return route.fulfill({ json: { items: state.apps.filter((app) => !filter || app.state === filter).map(item => adminApp(item)) } });
      }
      const selected = state.apps.find((app) => pathname.endsWith(`/${app.id}`));
      return selected
        ? route.fulfill({ json: adminApp(selected) })
        : route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    const body = request.postDataJSON();
    state.reviews.push({ body, key: request.headers()['idempotency-key'] });
    if (loseFirst && state.reviews.length === 1) return route.abort();
    if (body.revision !== state.apps[0].revision) return route.fulfill({ status: 409, json: { code: 'conflict' } });
    const next = { approve: 'active', changes_requested: 'changes_requested', suspend: 'suspended' }[body.decision];
    state.apps = [{ ...state.apps[0], state: next, approved_scopes: body.approved_scopes, policy: body.policy ?? state.apps[0].policy, note: '', revision: state.apps[0].revision + 1 }];
    return route.fulfill({ json: state.apps[0] });
  });
  return state;
}

test('approval sends the chosen scopes and limits and retries a lost result with the same request', async ({ page }, info) => {
  const all = catalogue(info); const o = all.openPlatform; const state = await server(page, [app({})]);
  await page.goto(`${base}/open-platform?lang=${info.project.metadata.locale}`);
  await page.getByRole('row').filter({ hasText: 'Timetable widget' }).getByRole('button', { name: o.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await drawer.getByRole('checkbox', { name: o.scopes.qq_binding_details, exact: true }).uncheck();
  await drawer.getByLabel(o.grantSeconds).fill(String(90 * 86_400));
  await drawer.getByRole('button', { name: o.submit.approve, exact: true }).click();
  await expect(drawer.getByText(all.common.uncertain, { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: all.common.retryOriginal, exact: true }).click();
  await expect(drawer.getByText(o.reviewed.active, { exact: true })).toBeVisible();
  expect(state.reviews).toHaveLength(2);
  expect(state.reviews[1]).toEqual(state.reviews[0]);
  expect(state.reviews[0].body).toEqual({ revision: 3, decision: 'approve', approved_scopes: ['profile', 'schedule'], policy: { grant_seconds: 90 * 86_400, token_seconds: 3600, daily_quota: 1000 } });
});

test('suspending saves the selected decision without requiring an explanation', async ({ page }, info) => {
  const all = catalogue(info); const o = all.openPlatform; const state = await server(page, [app({ state: 'active', approved_scopes: ['profile'] })], { loseFirst: false });
  await page.goto(`${base}/open-platform?lang=${info.project.metadata.locale}`);
  await page.getByText(o.state.active, { exact: true }).first().click();
  await page.getByRole('row').filter({ hasText: 'Timetable widget' }).getByRole('button', { name: o.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByRole('radio', { name: o.decisions.changes_requested, exact: true })).toHaveCount(0);
  await drawer.getByRole('radio', { name: o.decisions.suspend, exact: true }).check();
  const submit = drawer.getByRole('button', { name: o.submit.suspend, exact: true });
  await expect(drawer.locator('textarea')).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(drawer.getByText(o.reviewed.suspended, { exact: true })).toBeVisible();
  expect(state.reviews.at(-1).body).toEqual({ revision: 3, decision: 'suspend', approved_scopes: [] });
});

test('requesting changes submits the decision directly and retains the application purpose', async ({ page }, info) => {
  const o = catalogue(info).openPlatform;
  const state = await server(page, [app({})], { loseFirst: false });
  await page.goto(`${base}/open-platform?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: o.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByText('Shows the timetable.', { exact: true })).toBeVisible();
  await drawer.getByRole('radio', { name: o.decisions.changes_requested, exact: true }).check();
  await drawer.getByRole('button', { name: o.submit.changes_requested, exact: true }).click();
  await expect(drawer.getByText(o.reviewed.changes_requested, { exact: true })).toBeVisible();
  expect(state.reviews[0].body).toEqual({ revision: 3, decision: 'changes_requested', approved_scopes: [] });
});

test('reviewing an active application preserves precise grant and token lifetimes', async ({ page }, info) => {
  const o = catalogue(info).openPlatform;
  const prior = { grant_seconds: 601, token_seconds: 119, daily_quota: 5 };
  const state = await server(page, [app({ state: 'active', approved_scopes: ['profile'], policy: prior })], { loseFirst: false });
  await page.goto(`${base}/open-platform?lang=${info.project.metadata.locale}`);
  await page.getByText(o.state.active, { exact: true }).first().click();
  await page.getByRole('button', { name: o.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await drawer.getByRole('button', { name: o.submit.approve, exact: true }).click();
  await expect.poll(() => state.reviews[0]?.body.policy).toEqual(prior);
});

test('the approval form rejects zero daily quota and token life beyond the grant', async ({ page }, info) => {
  const o = catalogue(info).openPlatform;
  const state = await server(page, [app({})], { loseFirst: false });
  await page.goto(`${base}/open-platform?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: o.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  const submit = drawer.getByRole('button', { name: o.submit.approve, exact: true });
  const quota = drawer.getByLabel(o.dailyQuota);
  await quota.fill('0');
  await expect(submit).toBeDisabled();
  await quota.fill('1');
  await drawer.getByLabel(o.grantSeconds).fill('119');
  await expect(submit).toBeDisabled();
  expect(state.reviews).toHaveLength(0);
  await drawer.getByLabel(o.tokenSeconds).fill('91');
  await submit.click();
  await expect(drawer.getByText(o.reviewed.active, { exact: true })).toBeVisible();
  expect(state.reviews[0].body.policy).toEqual({ grant_seconds: 119, token_seconds: 91, daily_quota: 1 });
});

test('the pending queue uses the server filter and opens overdue acknowledgements', async ({ page }, info) => {
  const o = catalogue(info).openPlatform;
  const locale = info.project.metadata.locale;
  const navigation = JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/navigation.json`, 'utf8'));
  const state = await server(page, [
    app({ id: 'active', name: 'Older active app', state: 'active' }),
    app({ id: 'pending', name: 'Pending synthetic app' }),
  ], { loseFirst: false });
  await page.route('**/api/v1/open-platform/admin/notices/overdue**', (route) => route.fulfill({ json: {
    items: [{ app_id: 'active', app_name: 'Older active app', owner: 'synthetic-owner', state: 'active', overdue_notices: 2, oldest_notice_at: '2026-11-01T00:00:00Z' }],
  } }));
  await page.goto(`${base}/open-platform?lang=${info.project.metadata.locale}`);
  await expect(page.getByText('Pending synthetic app', { exact: true })).toBeVisible();
  await expect(page.getByText('Older active app', { exact: true })).toHaveCount(0);
  expect(state.queries).toEqual([{ pathname: '/api/v1/open-platform/admin/apps', filter: 'pending' }]);
  await page.getByRole('main').getByRole('link', { name: o.overdue.title, exact: true }).click();
  await expect(page).toHaveURL(/\/open-platform\/overdue(?:\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: navigation.overdueNotices, exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  await expect(page.getByRole('row').filter({ hasText: 'Older active app' })).toHaveCount(1);
});
