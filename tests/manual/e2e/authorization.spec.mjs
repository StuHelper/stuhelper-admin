import fs from 'node:fs/promises';

import { expect, test } from 'playwright/test';

import { fixture } from './fixture.mjs';
import { adminPage, signIn } from './session.mjs';

test('role creation, grant and revocation change the member access and the database together',async({browser,page})=>{
  const { access:a, common }=JSON.parse(await fs.readFile('apps/web-antd/src/locales/langs/zh-CN/page.json','utf8'));
  const member=await browser.newContext({baseURL:'http://127.0.0.1:18852',ignoreHTTPSErrors:true});
  try {
    await signIn(await member.newPage(),'member');
    const modules='/api/v1/admin/modules';
    const before=await member.request.get(modules);
    expect(before.status()).toBe(403);
    await signIn(page,'reviewer');
    await page.goto(adminPage('/system/roles'));
    await page.getByRole('button',{name:a.newRole,exact:true}).click();
    const drawer=page.locator('.ant-drawer-content:visible');
    const create=drawer.getByRole('button',{name:a.createRole,exact:true});
    await expect(create).toBeDisabled();
    await page.locator('#access-role-id').fill('manual-sweep-read');
    await page.locator('#access-role-name').fill('合成只读角色');
    await page.locator('#access-role-capabilities').fill('platform.modules');
    await page.locator('#access-role-capabilities').press('Enter');
    await page.locator('#access-role-reason').fill('仅隔离验收');
    const reply=page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/roles'));
    await create.click();
    const replyResponse = await reply;
    expect(replyResponse.ok()).toBe(true);
    const target=await fixture('member-authorization');
    expect(target).toMatchObject({roles:1,grants:0});
    await drawer.locator('.ant-drawer-close').click();
    await page.getByLabel(a.subject,{exact:true}).fill(target.subject);
    await page.getByRole('button',{name:common.search,exact:true}).click();
    await page.getByLabel(a.roleId,{exact:true}).fill('manual-sweep-read');
    await page.getByLabel(a.module,{exact:true}).fill('platform');
    await page.getByLabel(common.reason,{exact:true}).fill('隔离账号只读查看模块状态');
    const grant=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname.endsWith('/grants'));
    await page.getByRole('button',{name:a.grant,exact:true}).click();
    const grantResponse = await grant;
    expect(grantResponse.ok()).toBe(true);
    expect(await fixture('member-authorization')).toMatchObject({grants:1});
    const permitted=await member.request.get(modules);
    expect(permitted.status()).toBe(200);
    await page.getByRole('row').filter({hasText:'合成只读角色'}).getByRole('button',{name:a.revoke,exact:true}).click();
    const revokeDialog=page.getByRole('dialog');
    const confirm=revokeDialog.getByRole('button',{name:a.confirmRevoke,exact:true});
    await expect(confirm).toBeDisabled();
    await revokeDialog.getByLabel(common.reason,{exact:true}).fill('隔离验收结束');
    await confirm.click();
    await expect.poll(()=>fixture('member-authorization')).toMatchObject({grants:0});
    const revoked=await member.request.get(modules);
    expect(revoked.status()).toBe(403);
  } finally { await member.close(); }
});
