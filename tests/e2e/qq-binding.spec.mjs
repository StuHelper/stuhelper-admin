import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
const connectCatalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/qqConnectSettings.json`, 'utf8'));
const auditCatalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/qqBindingAudit.json`, 'utf8'));
function fill(text, values) {
  let out = text;
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value);
  return out;
}
const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? '18786'}`;
const owner = 'aXNzdWVy:c3ViamVjdA';
const reference = 'QQC-ABCDEFGHIJKLMNOP';

// QQ binding administration following the contract: masked number, per-part revisions.
async function server(page) {
  const state = { status: { complete: true, onebot: { bound: true, revision: 2 }, connect: { bound: true, revision: 1 }, number_mode: 'code', qq_number_verified: true, connect_login: 'linked', qq_number: '28******56' }, reads: [], releases: [], writes: [], conflictReads: [], allowConflict: true, holderBound: true, settings: { number_mode: 'code', revision: 1 } };
  await page.route('**/api/v1/information-query/users/search', (route) => {
    const { query, mode } = route.request().postDataJSON();
    expect(mode).toBe('selector');
    return route.fulfill({ json: {
      has_more: false,
      items: query === 'Alice' ? [{ account: owner, nickname: 'Alice', short_id: 'a1' }] : [],
    } });
  });
  await page.route('**/api/v1/qq-binding/admin/code-guide/bots', route => route.fulfill({ json: { items: [] } }));
  state.connectSettings = { enabled: true, available: true, revision: 1 };
  state.connectWrites = [];
  await page.route('**/api/v1/qq-binding/admin/connect-settings', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: state.connectSettings });
    const body = request.postDataJSON();
    state.connectWrites.push({ body, key: request.headers()['idempotency-key'] });
    if (body.revision !== state.connectSettings.revision) return route.fulfill({ status: 409, json: { code: 'qq_binding_revision_conflict' } });
    state.connectSettings = { ...state.connectSettings, ...body, revision: body.revision + 1 };
    return route.fulfill({ json: state.connectSettings });
  });
  await page.route('**/api/v1/qq-binding/admin/settings', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: state.settings });
    const body = request.postDataJSON();
    state.writes.push({ body, key: request.headers()['idempotency-key'] });
    state.settings = { ...body, revision: body.revision + 1 };
    return route.fulfill({ json: state.settings });
  });
  await page.route('**/api/v1/qq-binding/admin/accounts/**', async (route) => {
    const request = route.request();
    const path = decodeURIComponent(new URL(request.url()).pathname);
    if (request.method() === 'GET') {
      state.reads.push(path);
      return path.endsWith(owner) ? route.fulfill({ json: state.status }) : route.fulfill({ status: 404, json: { code: 'qq_binding_not_found' } });
    }
    const body = request.postDataJSON();
    state.releases.push({ path, body, key: request.headers()['idempotency-key'] });
    if (body.revision !== state.status[body.kind].revision) return route.fulfill({ status: 409, json: { code: 'qq_binding_revision_conflict' } });
    state.status = { ...state.status, complete: false, qq_number: body.kind === 'onebot' ? '' : state.status.qq_number, [body.kind]: { bound: false, revision: body.revision + 1 } };
    if (body.kind === 'connect') state.status.connect_login = 'unbound';
    if (body.kind === 'onebot') state.status.qq_number_verified = false;
    return route.fulfill({ json: state.status });
  });
  await page.route('**/api/v1/qq-binding/admin/conflicts/**', async (route) => {
    state.conflictReads.push(new URL(route.request().url()).pathname);
    if (!state.allowConflict) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    return route.fulfill({ json: {
      conflict_ref: reference,
      kind: 'connect',
      requester_owner: 'issuer:requester',
      holder_owner: owner,
      holder_bound: state.holderBound,
      holder_revision: 42,
      created_at: '2026-12-02T01:00:00Z',
      expires_at: '2026-12-03T01:00:00Z',
    } });
  });
  return state;
}

async function selectAlice(page, copy) {
  await page.locator('#qq-binding-owner').fill('Alice');
  await page.getByRole('button', { name: copy.userSearch.submit, exact: true }).click();
  await page.getByRole('button', { name: copy.userSearch.select, exact: true }).click();
}

test('looking up an account shows the masked number and releasing one part keeps the others', async ({ page }, info) => {
  const all = catalogue(info); const q = all.qqBinding; const state = await server(page);
  const translations = auditCatalogue(info);
  await page.goto(`${base}/qq-binding?lang=${info.project.metadata.locale}`);
  await page.locator('#qq-binding-owner').fill('missing-user');
  await page.getByRole('button', { name: all.userSearch.submit, exact: true }).click();
  await expect(page.getByText(all.lookup.empty, { exact: true })).toBeVisible();
  await selectAlice(page, all);
  await expect(page.getByText(owner, { exact: true })).toHaveCount(0);
  await expect(page.getByText(q.complete, { exact: true })).toBeVisible();
  await expect(page.getByText(fill(q.number, { number: '28******56' }), { exact: true })).toBeVisible();
  await expect(page.getByText(translations.loginPresent, { exact: true })).toBeVisible();
  await page.getByRole('listitem').filter({ hasText: q.parts.connect }).getByRole('button', { name: q.release, exact: true }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: q.confirmRelease, exact: true });
  await expect(confirm).toBeEnabled();
  await expect(dialog.getByText(translations.connectReleaseHint, { exact: true })).toBeVisible();
  await expect(dialog.locator('input, textarea')).toHaveCount(0);
  await confirm.click();
  await expect(page.getByText(fill(q.released, { part: q.parts.connect }), { exact: true })).toBeVisible();
  await expect(page.getByText(q.incomplete, { exact: true })).toBeVisible();
  await expect(page.getByText(translations.connectReleaseHint, { exact: true })).toBeVisible();
  expect(state.releases).toEqual([{ path: `/api/v1/qq-binding/admin/accounts/${owner}/release`, body: { kind: 'connect', revision: 1 }, key: expect.any(String) }]);
  await expect(page.getByRole('listitem').filter({ hasText: q.parts.onebot }).getByText(q.bound, { exact: true })).toBeVisible();
  await expect(page.getByText(translations.loginUnbound, { exact: true })).toBeVisible();
});

test('an administrator can release a Casdoor-only QQ sign-in link', async ({ page }, info) => {
  const all = catalogue(info);
  const q = all.qqBinding;
  const audit = auditCatalogue(info);
  const state = await server(page);
  state.status = { ...state.status, complete: false, connect: { bound: false, revision: 0 }, connect_login: 'reauthorize' };
  await page.goto(`${base}/qq-binding?lang=${info.project.metadata.locale}`);
  await selectAlice(page, all);
  const connect = page.getByRole('listitem').filter({ hasText: q.parts.connect });
  await connect.getByRole('button', { name: q.release, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: q.confirmRelease, exact: true }).click();
  await expect(page.getByText(audit.loginUnbound, { exact: true })).toBeVisible();
  await expect(connect.getByRole('button', { name: q.release, exact: true })).toHaveCount(0);
  expect(state.releases).toEqual([{ path: `/api/v1/qq-binding/admin/accounts/${owner}/release`, body: { kind: 'connect', revision: 0 }, key: expect.any(String) }]);
});

test('checks ownership by reference and keeps account keys out of the interface', async ({ page }, info) => {
  const q = catalogue(info).qqBinding; const audit = auditCatalogue(info); const state = await server(page);
  await page.goto(`${base}/qq-binding?lang=${info.project.metadata.locale}`);
  const input = page.getByLabel(audit.reference, { exact: true });
  const submit = page.getByRole('button', { name: audit.inspectConflict, exact: true });
  await input.fill('invalid');
  await expect(submit).toBeDisabled();
  await input.fill(reference);
  await submit.click();
  await expect(page.getByText(reference, { exact: true })).toBeVisible();
  await expect(page.getByText('issuer:requester', { exact: true })).toHaveCount(0);
  await expect(page.getByText(owner, { exact: true })).toHaveCount(0);
  await expect(page.getByText(q.parts.connect, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: audit.holder, exact: true }).click();
  await expect(page.getByText(q.complete, { exact: true })).toBeVisible();
  expect(state.conflictReads).toEqual([`/api/v1/qq-binding/admin/conflicts/${reference}`]);
  state.holderBound = false;
  await submit.click();
  await expect(page.getByText(audit.holderChanged, { exact: true })).toBeVisible();
  state.allowConflict = false;
  await submit.click();
  await expect(page.getByText('issuer:requester', { exact: true })).toHaveCount(0);
  await expect(page.getByText(owner, { exact: true })).toHaveCount(0);
  await expect(page.getByText(q.complete, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeVisible();
  expect(state.releases).toEqual([]);
});

test('an administrator can switch the QQ number linking method', async ({ page }, info) => {
  const q = catalogue(info).qqBinding; const state = await server(page);
  await page.goto(`${base}/qq-binding?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('radio', { name: q.modeCode })).toBeChecked();
  const save = page.getByRole('button', { name: q.saveMode });
  await expect(save).toBeDisabled();
  await page.getByRole('radio', { name: q.modeManual }).check();
  await save.click();
  await expect(page.getByText(q.modeSaved, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ body: { number_mode: 'manual', revision: 1 }, key: expect.any(String) }]);
  await page.reload();
  await expect(page.getByRole('radio', { name: q.modeManual })).toBeChecked();
});


test('the administrator pauses new QQ Connect authorizations without changing bindings', async ({ page }, info) => {
  const translations = catalogue(info);
  const connect = connectCatalogue(info);
  const state = await server(page);
  await page.goto(`${base}/qq-binding?lang=${info.project.metadata.locale}`);
  const setting = page.getByRole('switch', { name: connect.enabled });
  await expect(setting).toBeChecked();
  await setting.click();
  await page.getByRole('button', { name: translations.common.save, exact: true }).click();
  await expect(page.getByText(connect.saved, { exact: true })).toBeVisible();
  expect(state.connectWrites).toEqual([{ body: { enabled: false, revision: 1 }, key: expect.any(String) }]);
  expect(state.status.connect.bound).toBe(true);
  await page.reload();
  await expect(setting).not.toBeChecked();
});
