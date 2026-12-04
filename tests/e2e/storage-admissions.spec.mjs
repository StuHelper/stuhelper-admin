import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const origin = 'http://127.0.0.1:18786';
const owner = 'owner:' + 'a'.repeat(64);
const target = '**/api/v1/storage/contribution-admission-policy';
const text = ({ project }) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${project.metadata.locale}/page.json`, 'utf8'));

const principal = { issuer: 'https://id.example.invalid', subject: 'contributor-user' };
const encoded = `${Buffer.from(principal.issuer).toString('base64url')}:${Buffer.from(principal.subject).toString('base64url')}`;
const chosenOwner = 'owner:' + 'b'.repeat(64);
async function mockInstances(page) {
  await page.route(`${target}/instances**`, route => route.fulfill({ json: {
    items: ['instance-one', 'instance-two', 'draft-instance'].map(id => ({ id, adapter: 'fixture', state: 'active' })),
    next_cursor: '',
  } }));
}
async function chooseInstance(page, key) {
  await page.locator('#admission-instance-0').press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(new RegExp(`^${key} ·`)).click();
}

test('edits account and group admissions and retries the original revision', async ({ page }, info) => {
  const labels = text(info);
  const navigation = JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/navigation.json`, 'utf8'));
  await schoolSession(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['storage.admissions'] },
  }));
  await mockInstances(page);
  const selections = [];
  await page.route('**/api/v1/information-query/users/search', route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'selector', query: 'person-from-fixture' });
    return route.fulfill({ json: { items: [{ account: encoded, nickname: 'Selected contributor', short_id: '0912' }], has_more: false } });
  });
  await page.route(`${target}/owner-domain`, route => {
    selections.push(route.request().postDataJSON());
    return route.fulfill({ json: { owner_domain: chosenOwner } });
  });
  const saves = [];
  let policy = {
    revision: 1,
    memberships: [{ owner_domain: owner, role_ids: ['reviewers'], group_ids: ['campus-storage'] }],
    rules: [{ subject_kind: 'group', subject_id: 'campus-storage', instance_id: 'instance-one', levels: ['public', 'quarantine'] }],
  };
  await page.route(target, async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: policy });
    const body = request.postDataJSON();
    saves.push({ body, key: request.headers()['idempotency-key'] });
    if (saves.length === 1) {
      policy = { ...body, revision: 2 };
      return route.abort('failed');
    }
    return route.fulfill({ json: policy });
  });

  await page.goto(`${origin}/storage/admissions?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('heading', { name: navigation.admission, exact: true })).toBeVisible();
  await expect(page.getByText(labels.admissions.quarantine, { exact: true })).toBeVisible();
  await expect(page.getByText(owner, { exact: true })).toHaveCount(0);
  await chooseInstance(page, 'instance-two');
  await page.getByRole('button', { name: labels.admissions.addMember, exact: true }).click();
  await page.locator('#admission-member-1').fill('person-from-fixture');
  await page.getByRole('button', { name: labels.userSearch.submit, exact: true }).click();
  await page.getByRole('button', { name: labels.userSearch.select, exact: true }).click();
  expect(selections).toEqual([principal]);
  await expect(page.getByText('Selected contributor', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: labels.common.save, exact: true }).click();
  await expect(page.getByRole('button', { name: labels.common.retryOriginal, exact: true })).toBeVisible();
  await page.getByRole('button', { name: labels.common.retryOriginal, exact: true }).click();
  await expect(page.getByRole('status')).toContainText(labels.common.saved);
  expect(saves).toHaveLength(2);
  expect(saves[1]).toEqual(saves[0]);
  expect(saves[0].body).toMatchObject({
    revision: 1,
    memberships: [{ owner_domain: owner }, { owner_domain: chosenOwner }],
    rules: [{ subject_kind: 'group', subject_id: 'campus-storage', instance_id: 'instance-two', levels: ['public', 'quarantine'] }],
  });
  expect(saves[0].key).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('admission rule conflicts preserve the draft and require comparing the current revision', async ({ page }, info) => {
  const { admissions, common } = text(info);
  await schoolSession(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['storage.admissions'] },
  }));
  await mockInstances(page);
  const requests = [];
  let policy = {
    revision: 1,
    memberships: [],
    rules: [{ subject_kind: 'group', subject_id: 'initial-group', instance_id: 'instance-one', levels: ['public'] }],
  };
  await page.route(target, async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: policy });
    const input = request.postDataJSON();
    requests.push({ input, key: request.headers()['idempotency-key'] });
    if (requests.length === 1) {
      policy = { ...policy, revision: 2, rules: [{ ...policy.rules[0], subject_id: 'current-group' }] };
      return route.fulfill({ status: 409, json: { code: 'conflict' } });
    }
    policy = { ...input, revision: 3 };
    return route.fulfill({ json: policy });
  });
  await page.goto(`${origin}/storage/admissions?lang=${info.project.metadata.locale}`);
  const save = page.getByRole('button', { name: common.save, exact: true });
  await chooseInstance(page, 'draft-instance');
  await save.click();
  await page.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(page.locator('.ant-select-selection-item').filter({ hasText: /^draft-instance ·/u })).toBeVisible();
  await expect(page.getByText('current-group', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: admissions.keepDraftRevision, exact: true }).click();
  await page.locator('#admission-subject-id-0').fill('current-group');
  await save.click();
  await expect(page.getByRole('status')).toContainText(common.saved);
  expect(requests[0].input.revision).toBe(1);
  expect(requests[1].input).toMatchObject({ revision: 2, rules: [{ subject_id: 'current-group', instance_id: 'draft-instance' }] });
  expect(requests[1].key).not.toBe(requests[0].key);
});

test('ledger-only configuration loads rules without exposing commerce', async ({ page }, info) => {
  const labels = text(info);
  await schoolSession(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['billing.manage', 'billing.ledger-only'] },
  }));
  const loads = [];
  await page.route('**/api/v1/billing/admin/**', route => {
    loads.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { items: [], next: '' } });
  });
  await page.goto(`${origin}/billing/config?lang=${info.project.metadata.locale}`);
  await expect(page.getByText(labels.billing.ledgerOnly, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: labels.billing.config.newRule, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: labels.billing.config.newChannel, exact: true })).toHaveCount(0);
  expect(loads).toEqual(['/api/v1/billing/admin/rules']);
});
