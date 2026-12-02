import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
function fill(text, values) {
  let out = text;
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value);
  return out;
}
const base = 'http://127.0.0.1:18786';
const any = { school: '*', group: '*', module: '*' };
const issuer = 'https://accounts.fixture.invalid';
const subjectKey = (subject) => `${Buffer.from(issuer).toString('base64url')}:${Buffer.from(subject).toString('base64url')}`;
const account = subjectKey('admin-1');
const rootAccount = subjectKey('root');
const roleTemplate = { id: 'school', name: '学校管理', label_key: 'platform.admin.role_template.school', capabilities: ['catalog.maintain'] };
const reviewer = { id: 'reviewer', name: 'Content reviewer', capabilities: ['reviews.moderate', 'resources.review'] };

// Platform administration server following the platform admin contract.
async function server(page, options = {}) {
  const state = { grants: options.grants ?? [], revision: 4, writes: [], reads: [] };
  await schoolSession(page, 'school-1', options.platformAdmin !== false);
  await page.route('**/api/v1/platform/admin/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = decodeURIComponent(url.pathname.replace('/api/v1/platform/admin', ''));
    if (request.method() === 'GET') {
      state.reads.push(`${path}${url.search}`);
      if (path === '/role-templates') return route.fulfill({ json: [reviewer, roleTemplate] });
      if (path === `/administrators/${account}/effective`) {
        const school = url.searchParams.get('school');
        if (options.delegated && school !== 'school-1') return route.fulfill({ status: 403, json: { code: 'forbidden' } });
        return route.fulfill({ json: {
          subject: account, revision: String(state.revision), authorization_mode: 'explicit_grants',
          grants: state.grants.map(grant => ({ ...grant, can_revoke: !options.readOnly })),
          can_grant: !options.readOnly,
        } });
      }
      if (path === `/administrators/${rootAccount}/effective`) {
        return route.fulfill({ json: { subject: rootAccount, revision: '1', grants: [], authorization_mode: 'platform_admin_all', can_grant: true } });
      }
      if (path === '/operations') return route.fulfill({ json: { source: 'platform', items: options.audit ?? [], next_cursor: '', partial: !!options.missing, missing_modules: options.missing ?? [], queried_modules: ['platform', 'billing'] } });
      return route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    const body = request.postDataJSON();
    state.writes.push({ method: request.method(), path, body, key: request.headers()['idempotency-key'] });
    if (options.loseFirstWrite && state.writes.length === 1) return route.abort();
    if (body.expected_revision !== String(state.revision)) return route.fulfill({ status: 409, json: { code: 'conflict' } });
    state.revision += 1;
    state.grants = request.method() === 'PUT' ? [...state.grants, { role: reviewer, scope: body.scope }] : state.grants.filter((grant) => grant.role.id !== body.role_id);
    return route.fulfill({ json: { revision: String(state.revision) } });
  });
  return state;
}

test('granting a role within a school scope and revoking it with a reason', async ({ page }, info) => {
  const all = catalogue(info); const a = all.access; const state = await server(page);
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await expect(page.getByText('Content reviewer', { exact: true })).toBeVisible();
  const search = page.getByRole('button', { name: all.common.search, exact: true });
  await page.getByLabel(a.subject).fill('admin-1');
  await expect(search).toBeDisabled();
  await page.getByLabel(a.subject).fill(`${issuer}|admin-1`);
  await page.getByLabel(a.school, { exact: true }).fill('school-1');
  await page.getByRole('button', { name: all.common.search, exact: true }).click();
  await expect(page.getByText(a.noGrants, { exact: true })).toBeVisible();
  const grant = page.getByRole('button', { name: a.grant, exact: true });
  await page.getByLabel(a.roleId).fill('reviewer');
  await expect(grant).toBeDisabled();
  await page.getByLabel(all.common.reason).fill('Joins the review team.');
  await grant.click();
  await expect(page.getByText(a.granted, { exact: true })).toBeVisible();
  expect(state.writes[0]).toEqual({ method: 'PUT', path: `/administrators/${account}/grants`, key: expect.any(String), body: { role_id: 'reviewer', scope: { school: 'school-1', group: '*', module: '*' }, expected_revision: '4', reason: 'Joins the review team.' } });

  await page.getByRole('row').filter({ hasText: 'Content reviewer' }).getByRole('button', { name: a.revoke, exact: true }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: a.confirmRevoke, exact: true });
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByText(account, { exact: true })).toBeVisible();
  await expect(page.getByLabel(a.subject)).toBeDisabled();
  await dialog.getByLabel(all.common.reason).fill('Left the team.');
  await confirm.click();
  await expect(page.getByText(a.revoked, { exact: true })).toBeVisible();
  expect(state.writes[1]).toEqual({ method: 'DELETE', path: `/administrators/${account}/grants`, key: expect.any(String), body: { role_id: 'reviewer', scope: { school: 'school-1', group: '*', module: '*' }, expected_revision: '5', reason: 'Left the team.' } });
});

test('a platform administrator is shown as holding every capability', async ({ page }, info) => {
  const all = catalogue(info); const a = all.access;
  await server(page);
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await page.getByLabel(a.subject).fill(rootAccount);
  await page.getByRole('button', { name: all.common.search, exact: true }).click();
  await expect(page.getByText(a.platformAdmin, { exact: true })).toBeVisible();
  await expect(page.getByText(a.roleTemplate.school, { exact: true })).toBeVisible();
});

test('delegated lookup sends the selected scope and independently respects read-only authorization', async ({ page }, info) => {
  const { access, common } = catalogue(info);
  const state = await server(page, { delegated: true, readOnly: true, platformAdmin: false, grants: [{ role: reviewer, scope: { ...any, school: 'school-1' } }] });
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await page.getByLabel(access.subject).fill(account);
  const school = page.getByLabel(access.school, { exact: true });
  await school.fill('school-2');
  const search = page.getByRole('button', { name: common.search, exact: true });
  await search.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await school.fill('school-1');
  await search.click();
  const grantRow = page.getByRole('row').filter({ hasText: 'Content reviewer' }).filter({ hasText: 'school-1' });
  await expect(grantRow).toBeVisible();
  await expect(grantRow.getByRole('button', { name: access.revoke, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: access.grant, exact: true })).toHaveCount(0);
  expect(new URL(state.reads.at(-1), base).searchParams.get('school')).toBe('school-1');
});

test('retrying a grant preserves its confirmed account, scope, revision and key', async ({ page }, info) => {
  const { access, common } = catalogue(info);
  const state = await server(page, { loseFirstWrite: true });
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await page.getByLabel(access.subject).fill(account);
  await page.getByLabel(access.school, { exact: true }).fill('school-1');
  await page.getByRole('button', { name: common.search, exact: true }).click();
  await page.getByLabel(access.roleId).fill('reviewer');
  await page.getByLabel(common.reason).fill('The reviewer joined the team.');
  await page.getByRole('button', { name: access.grant, exact: true }).click();
  await expect(page.getByText(common.uncertain, { exact: true })).toBeVisible();
  await expect(page.getByLabel(access.subject)).toBeDisabled();
  await page.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(page.getByText(access.granted, { exact: true })).toBeVisible();
  expect(state.writes).toHaveLength(2);
  expect(state.writes[1]).toEqual(state.writes[0]);
  expect(state.writes[0].path).toBe(`/administrators/${account}/grants`);
  expect(state.writes[0].body).toMatchObject({ expected_revision: '4', scope: { ...any, school: 'school-1' } });
});

test('the operation log merges modules and names the modules that could not answer', async ({ page }, info) => {
  const all = catalogue(info); const u = all.audit;
  const record = { id: 'a1', source: 'billing', actor: 'admin-1', action: 'refund.review', target: 'order-9', scope: any, reason: 'Duplicate charge', result: 'success', created_at: '2026-11-08T01:00:00Z' };
  const state = await server(page, { audit: [record], missing: ['verification'] });
  await page.goto(`${base}/system/audit?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('cell', { name: 'order-9' })).toBeVisible();
  await expect(page.getByText(u.results.success, { exact: true })).toBeVisible();
  await expect(page.getByText(fill(u.partial, { modules: u.sources.verification }), { exact: true })).toBeVisible();
  await page.getByLabel(u.actor).fill('admin-1');
  await page.getByRole('button', { name: all.common.search, exact: true }).click();
  await expect.poll(() => state.reads.at(-1)).toBe('/operations?actor=admin-1&limit=50');
});

test.describe('operation log time zone', () => {
  test.use({ timezoneId: 'UTC' });

  test('submits audit dates as instants in the application time zone', async ({ page }, info) => {
    const { audit, common } = catalogue(info);
    const state = await server(page);
    await page.goto(`${base}/system/audit?lang=${info.project.metadata.locale}`);
    const from = page.locator('#audit-from');
    await from.click();
    await from.fill('2026-12-02 02:31:09');
    await from.press('Enter');
    await page.getByRole('button', { name: common.search, exact: true }).click();
    await expect.poll(() => new URL(state.reads.at(-1), base).searchParams.get('from'))
      .toBe('2026-12-01T18:31:09.000Z');
    await expect(page.getByText(fill(common.timeZoneInput, { zone: 'Asia/Shanghai' }), { exact: true })).toHaveCount(2);
  });
});
