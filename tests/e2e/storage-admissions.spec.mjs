import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const origin = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const owner = 'owner:' + 'a'.repeat(64);
const target = '**/api/v1/storage/contribution-admission-policy';
const policyTarget = /\/api\/v1\/storage\/contribution-admission-policy(?:\?.*)?$/u;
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
async function chooseByName(page, field, name) {
  await openSelect(page, field);
  await field.fill(name);
  await page.locator('.ant-select-dropdown:visible').getByTitle(name, { exact: true }).click();
}
async function openSelect(page, field) {
  await page.locator('.ant-select').filter({ has: field }).locator('.ant-select-selector').click();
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
  await page.route(policyTarget, async (route) => {
    const request = route.request();
    expect(new URL(request.url()).searchParams.get('include')).toBe('subject_catalog');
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
  await expect(page.locator('#admission-directory-name')).toHaveCount(0);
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
  expect(saves[0].body).not.toHaveProperty('subject_catalog');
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
    subject_catalog: { groups: [{ id: 'initial-group', name: 'Initial group' }], roles: [] },
  };
  await page.route(policyTarget, async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: policy });
    const input = request.postDataJSON();
    requests.push({ input, key: request.headers()['idempotency-key'] });
    if (requests.length === 1) {
      policy = {
        ...policy, revision: 2, rules: [{ ...policy.rules[0], subject_id: 'current-group' }],
        subject_catalog: { groups: [{ id: 'current-group', name: 'Current group' }], roles: [] },
      };
      return route.fulfill({ status: 409, json: { code: 'conflict' } });
    }
    policy = { ...input, revision: 3 };
    return route.fulfill({ json: policy });
  });
  await page.goto(`${origin}/storage/admissions?lang=${info.project.metadata.locale}`);
  const save = page.getByRole('button', { name: common.save, exact: true });
  await chooseInstance(page, 'draft-instance');
  await page.locator('#admission-directory-name').fill('Local Role');
  await page.getByRole('button', { name: admissions.applySubjectName, exact: true }).click();
  await save.click();
  await page.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(page.locator('.ant-select-selection-item').filter({ hasText: /^draft-instance ·/u })).toBeVisible();
  await expect(page.getByText('Current group', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: admissions.keepDraftRevision, exact: true }).click();
  await chooseByName(page, page.locator('#admission-subject-id-0'), 'Current group');
  await save.click();
  await expect(page.getByRole('status')).toContainText(common.saved);
  expect(requests[0].input.revision).toBe(1);
  expect(requests[1].input).toMatchObject({ revision: 2, rules: [{ subject_id: 'current-group', instance_id: 'draft-instance' }] });
  expect(requests[1].input.subject_catalog).toEqual({
    groups: [{ id: 'current-group', name: 'Current group' }], roles: requests[0].input.subject_catalog.roles,
  });
  expect(requests[1].input.subject_catalog.roles).toEqual([{ id: expect.any(String), name: 'Local Role' }]);
  expect(requests[1].key).not.toBe(requests[0].key);
});

test('names storage admission subjects without exposing generated references', async ({ page }, info) => {
  const { admissions, common, errors } = text(info);
  await schoolSession(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['storage.admissions'] },
  }));
  await mockInstances(page);
  let denied = false;
  let policy = {
    revision: 7,
    rules: [{ subject_kind: 'group', subject_id: 'legacy-group', levels: ['public'] }],
    memberships: [{ owner_domain: owner, role_ids: [], group_ids: ['legacy-group'] }],
    subject_catalog: { roles: [], groups: [] },
  };
  const writes = [];
  await page.route(policyTarget, (route) => {
    const request = route.request();
    expect(new URL(request.url()).searchParams.get('include')).toBe('subject_catalog');
    if (denied) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    if (request.method() === 'PUT') {
      const body = request.postDataJSON();
      writes.push({ body, key: request.headers()['idempotency-key'] });
      policy = { ...body, revision: policy.revision + 1 };
    }
    return route.fulfill({ json: policy });
  });

  await page.goto(`${origin}/storage/admissions?lang=${info.project.metadata.locale}`);
  const kind = page.locator('#admission-directory-kind');
  const existing = page.locator('#admission-directory-subject');
  const name = page.locator('#admission-directory-name');
  const apply = page.getByRole('button', { name: admissions.applySubjectName, exact: true });
  const save = page.getByRole('button', { name: common.save, exact: true });
  await expect(apply).toBeDisabled();
  await name.fill('存储贡献审核');
  let prompted = false;
  page.once('dialog', async (dialog) => {
    prompted = true;
    await dialog.dismiss();
  });
  await openSelect(page, kind);
  await page.locator('.ant-select-dropdown:visible').getByTitle(admissions.group, { exact: true }).click();
  await expect(name).toHaveValue('存储贡献审核');
  expect(prompted).toBe(true);
  await apply.click();
  await name.fill('存储贡献审核');
  await expect(apply).toBeDisabled();
  await expect(page.getByText(admissions.subjectNameDuplicate, { exact: true })).toBeVisible();
  await name.clear();
  await openSelect(page, kind);
  await page.locator('.ant-select-dropdown:visible').getByTitle(admissions.group, { exact: true }).click();
  await chooseByName(page, existing, 'legacy-group');
  await name.fill('既有资料组');
  await apply.click();
  await name.fill('新资料贡献组');
  await apply.click();

  await page.getByRole('button', { name: admissions.addRule, exact: true }).click();
  await openSelect(page, page.locator('#admission-subject-1'));
  await page.locator('.ant-select-dropdown:visible').getByTitle(admissions.role, { exact: true }).click();
  await chooseByName(page, page.locator('#admission-subject-id-1'), '存储贡献审核');

  const memberRole = page.locator('#admission-role-0');
  await openSelect(page, memberRole);
  await memberRole.fill('unregistered-literal');
  await memberRole.press('Enter');
  const roleTags = page.locator('.ant-select').filter({ has: memberRole }).locator('.ant-select-selection-item');
  await expect(roleTags).toHaveCount(0);
  await memberRole.fill('存储贡献审核');
  await memberRole.press('Enter');
  await expect(roleTags).toContainText('存储贡献审核');
  await memberRole.press('Escape');
  const memberGroup = page.locator('#admission-group-0');
  await openSelect(page, memberGroup);
  await memberGroup.fill('新资料贡献组');
  await memberGroup.press('Enter');
  await expect(page.locator('.ant-select').filter({ has: memberGroup }).locator('.ant-select-selection-item')).toHaveCount(2);
  await memberGroup.press('Escape');
  await save.click();
  await expect(page.getByRole('status')).toContainText(common.saved);
  expect(writes).toHaveLength(1);
  const [role] = writes[0].body.subject_catalog.roles;
  const newGroup = writes[0].body.subject_catalog.groups.find((item) => item.name === '新资料贡献组');
  expect(role).toMatchObject({ id: expect.stringMatching(/^[\da-f-]{36}$/iu), name: '存储贡献审核' });
  expect(newGroup?.id).toMatch(/^[\da-f-]{36}$/iu);
  expect(writes[0].body).toMatchObject({
    revision: 7,
    rules: [
      { subject_kind: 'group', subject_id: 'legacy-group', levels: ['public'] },
      { subject_kind: 'role', subject_id: role.id, levels: ['public'] },
    ],
    memberships: [{ owner_domain: owner, role_ids: [role.id], group_ids: ['legacy-group', newGroup.id] }],
    subject_catalog: { groups: [{ id: 'legacy-group', name: '既有资料组' }, newGroup], roles: [role] },
  });
  expect(writes[0].key).toBeTruthy();

  await page.reload();
  await expect(page.getByText('既有资料组', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('新资料贡献组', { exact: true })).toBeVisible();
  await expect(page.getByText(role.id, { exact: true })).toHaveCount(0);
  await expect(page.getByText(newGroup.id, { exact: true })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  const screenshots = process.env.STUHELPER_ADMISSION_SCREENSHOTS;
  if (screenshots) {
    await openSelect(page, existing);
    await existing.fill('存储');
    await expect(page.locator('.ant-select-dropdown:visible').getByTitle('存储贡献审核', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${screenshots}/admission-subjects-${info.project.name}.png`, animations: 'disabled' });
    await existing.press('Escape');
  }
  await name.fill('Unsaved private label');
  denied = true;
  await page.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(errors.forbidden);
  await expect(name).toHaveCount(0);
  await expect(page.getByText('新资料贡献组', { exact: true })).toHaveCount(0);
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
