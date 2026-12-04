import fs from 'node:fs/promises';

import { expect, test } from 'playwright/test';

import { adminPage, signIn } from './session.mjs';

const labels = JSON.parse(await fs.readFile('apps/web-antd/src/locales/langs/zh-CN/page.json', 'utf8'));

test('overview shows actual module states and opens the corresponding work queue', async ({ page }) => {
  await signIn(page, 'reviewer');
  const modules = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/admin/modules');
  await page.goto(adminPage('/'));
  const response = await modules;
  expect(response.status()).toBe(200);
  const records = await response.json();
  expect(records.length).toBeGreaterThan(0);
  const show = page.getByRole('button', {name: labels.overview.showModules, exact: true});
  await show.click();
  for (const {id} of records) {
    await expect(page.getByRole('cell', {name:id,exact:true})).toBeVisible();
  }
  await page.getByRole('button', {name: labels.overview.hideModules, exact: true}).click();
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  const queue = page.locator('section a[href$="/moderation/queue"]').first();
  await queue.click();
  await expect(page).toHaveURL(/\/moderation\/queue$/);
});

test('changing a school eligibility rule persists only the selected action', async ({page}) => {
  await signIn(page, 'reviewer');
  await page.goto(adminPage('/system/eligibility'));
  const url = '/api/v1/platform/eligibility/school/resources.purchase';
  const other = '/api/v1/platform/eligibility/school/resources.download.restricted';
  async function read(path) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  }
  const initial = await read(url);
  const unchanged = await read(other);
  const row = page.getByRole('row').filter({hasText:'resources.purchase'});
  const e = labels.eligibility;
  await row.getByRole('button', {name: e.edit.school.replace('{action}',e.actions.resources_purchase), exact:true}).click();
  const drawer = page.locator('.ant-drawer-content:visible');
  const save = drawer.getByRole('button', {name:labels.common.save, exact:true});
  await expect(save).toBeDisabled();
  const condition = drawer.getByRole('checkbox', {name:e.conditions.identity_verified,exact:true});
  const active = initial.conditions.includes('identity_verified');
  await condition.setChecked(!active);
  const reply = page.waitForResponse(r => r.request().method()==='PUT' && new URL(r.url()).pathname===url);
  await save.click();
  const write = await reply;
  expect(write.status()).toBe(200);
  const updated = await read(url);
  expect(updated.version).not.toBe(initial.version);
  expect(updated.conditions.includes('identity_verified')).toBe(!active);
  const otherAfter = await read(other);
  expect(otherAfter.conditions).toEqual(unchanged.conditions);
  await page.reload();
  await expect(row).toBeVisible();
});

test('membership plan creation, price edit and stop survive a page reload', async ({page}) => {
  const m = labels.billing.memberships;
  await signIn(page, 'reviewer');
  await page.goto(adminPage('/billing/memberships'));
  await page.getByRole('button', {name:m.new, exact:true}).click();
  const drawer = page.locator('.ant-drawer-content:visible');
  const save = drawer.getByRole('button', {name:labels.common.save, exact:true});
  await expect(save).toBeDisabled();
  await expect(drawer.locator('#plan-id')).toHaveCount(0);
  await drawer.locator('#plan-name').fill('隔离会员套餐');
  await drawer.locator('#plan-days').fill('45');
  await expect(save).toBeDisabled();
  await drawer.locator('#plan-points').fill('75');
  const collection = '/api/v1/billing/admin/membership-plans';
  const creating = page.waitForResponse(r => r.request().method()==='PUT' && new URL(r.url()).pathname.startsWith(collection + '/'));
  await save.click();
  const first = await creating;
  expect(first.ok()).toBe(true);
  const created = await first.json();
  const id = created.id;
  expect(id).toMatch(/^membership-[0-9a-f-]{36}$/u);
  expect(created).toMatchObject({enabled:true,valid_seconds:45*86_400,points:75});
  const endpoint = collection + '/' + id;
  expect(new URL(first.url()).pathname).toBe(endpoint);
  const observe = method => page.waitForResponse(r => r.request().method()===method && new URL(r.url()).pathname===endpoint);
  await page.reload();
  const row = page.getByRole('row').filter({hasText:'隔离会员套餐'});
  await row.getByRole('button',{name:labels.common.edit,exact:true}).click();
  await expect(drawer.locator('#plan-id')).toHaveCount(0);
  await drawer.locator('#plan-points').fill('80');
  const editing = observe('PUT');
  await save.click();
  const second = await editing;
  const edited = await second.json();
  expect(edited).toMatchObject({id, points:80, version:created.version+1});
  await page.reload();
  await row.getByRole('button',{name:m.stop,exact:true}).click();
  const stopping = observe('DELETE');
  await page.locator('.ant-popconfirm:visible .ant-btn-primary').click();
  const stopped = await stopping;
  expect(stopped.ok()).toBe(true);
  const plans = page.waitForResponse(r => r.request().method()==='GET' && new URL(r.url()).pathname===collection);
  await page.reload();
  const listResponse = await plans;
  const list = await listResponse.json();
  expect(list.items).toContainEqual(expect.objectContaining({id, enabled:false, points:80}));
  await expect(row).toContainText('隔离会员套餐');
  await expect(row.getByRole('button',{name:m.stop,exact:true})).toHaveCount(0);
});
