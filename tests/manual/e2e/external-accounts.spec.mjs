import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';

import { expect, test } from 'playwright/test';

import { fixture } from './fixture.mjs';
import { adminPage, signIn } from './session.mjs';

const labels = JSON.parse(await fs.readFile('apps/web-antd/src/locales/langs/zh-CN/page.json', 'utf8'));
const button = (root,name) => root.getByRole('button',{name,exact:true});

test('QQ binding release affects only the confirmed part and records the operator action', async ({page}) => {
  const q = labels.qqBinding;
  await signIn(page,'reviewer');
  await page.goto(adminPage('/qq-binding'));
  const lookup = button(page,q.lookup);
  await expect(lookup).toBeDisabled();
  const before = await fixture('manual-bindings','POST');
  expect(before.bound).toBe(3);
  await page.locator('#qq-binding-owner').fill(before.owner);
  await lookup.click();
  await expect(page.getByText(q.complete,{exact:true})).toBeVisible();
  for (const [index,kind] of ['connect','official','onebot'].entries()) {
    const part = page.getByRole('listitem').filter({hasText:q.parts[kind]});
    await button(part,q.release).click();
    const dialog = page.getByRole('dialog');
    const confirm = button(dialog,q.confirmRelease);
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(q.reason).fill('隔离验收解绑');
    const observing = page.waitForResponse(r => r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/release'));
    await confirm.click();
    const response = await observing;
    expect(response.status()).toBe(200);
    const updated = await response.json();
    expect(updated[kind].bound).toBe(false);
    expect(await fixture('manual-bindings')).toMatchObject({bound:2-index});
    await lookup.click();
    await expect(button(part,q.release)).toHaveCount(0);
  }
  const after = await fixture('manual-bindings');
  expect(after.audited-before.audited).toBeGreaterThanOrEqual(3);
});

test('open platform changes requested, resubmission, approval and suspension persist', async ({browser,page}) => {
  const o = labels.openPlatform;
  const member = await browser.newContext({baseURL:'http://127.0.0.1:18852',ignoreHTTPSErrors:true});
  try {
    await signIn(await member.newPage(),'member');
    const session = await member.request.get('/api/v1/auth/session');
    const {csrf_token:csrf} = await session.json();
    const input = {name:'隔离验收应用',purpose:'合成账号验收',redirect_uris:['https://example.invalid/callback'],requested_scopes:['profile'],client_type:'public'};
    async function send(path) {
      const response = await member.request.post(path,{data:input,headers:{Origin:'http://127.0.0.1:18852','X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()}});
      expect(response.status()).toBe(200);
      return response.json();
    }
    const app = await send('/api/v1/open-platform/apps');
    await signIn(page,'reviewer');
    const applications = await page.request.get('/api/v1/open-platform/admin/apps');
    expect(applications.status()).toBe(200);
    const list = await applications.json();
    expect(list.items).toContainEqual(expect.objectContaining({id:app.id,owner:expect.any(String),active_grants:0}));
    for (const [choice,state] of [['changes_requested','changes_requested'],['approve','active'],['suspend','suspended']]) {
      await page.goto(adminPage('/open-platform'));
      if(choice==='suspend') await page.getByText(o.state.active,{exact:true}).first().click();
      await expect(page.locator('.ant-alert-error:visible')).toHaveCount(0);
      await button(page.getByRole('row').filter({hasText:input.name}),o.review).click({timeout:6000});
      const drawer = page.locator('.ant-drawer-content:visible');
      await drawer.getByRole('radio',{name:o.decisions[choice],exact:true}).check();
      const submit = button(drawer,o.submit[choice]);
      await expect(drawer.locator('textarea')).toHaveCount(0);
      await expect(submit).toBeEnabled();
      const wait = page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/review'));
      await submit.click();
      const response = await wait;
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON()).not.toHaveProperty('note');
      const record = await response.json();
      expect(record.state).toBe(state);
      expect(await fixture('manual-app-state')).toMatchObject({state,revision:record.revision});
      if(choice==='changes_requested') { input.revision=record.revision; await send('/api/v1/open-platform/apps/'+app.id+'/submit'); }
    }
  } finally { await member.close(); }
});
