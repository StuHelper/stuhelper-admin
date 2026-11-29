import fs from 'node:fs/promises';

import { expect, test } from 'playwright/test';

import { fixture } from './fixture.mjs';
import { adminPage, signIn } from './session.mjs';

const labels=JSON.parse(await fs.readFile('apps/web-antd/src/locales/langs/zh-CN/page.json','utf8'));
const btn=(root,label)=>root.getByRole('button',{name:label,exact:true});

for(const spec of [
  {route:'/resources/categories', key:'category', create:'newCategory',id:'manual-sweep-category',input:'#categoriesview-field-1',name:'验收资料分类'},
  {route:'/resources/directories',key:'directory',create:'newFolder',id:'manual-sweep-folder',input:'#directoriesview-field-1',name:'验收资料目录'},
]){
  test(spec.route+' creates and renames a record with a stable ID',async({page})=>{
    await signIn(page,'reviewer');
    await page.goto(adminPage(spec.route));
    await btn(page,labels.resources[spec.create]).click();
    const drawer=page.locator('.ant-drawer-content:visible');
    const id=drawer.locator(spec.input); const name=drawer.locator('input[lang=zh-CN]').first();
    await id.fill(spec.id);
    await expect(btn(drawer,labels.common.save)).toBeDisabled();
    await name.fill(spec.name);
    const submit=async()=>{
      const reply=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname.endsWith('/'+spec.id));
      await btn(drawer,labels.common.save).click();
      const response=await reply;
      expect(response.ok()).toBe(true);
    };
    await submit();
    const first=await fixture('configured-data');
    expect(first[spec.key]).toMatchObject({id:spec.id,names:{'zh-CN':spec.name},revision:1});
    await page.reload();
    const row=page.getByRole('row').filter({hasText:spec.name});
    await btn(row,labels.common.edit).click();
    await expect(id).toHaveAttribute('readonly','');
    await name.fill(spec.name+'二');
    await submit();
    const second=await fixture('configured-data');
    expect(second[spec.key]).toMatchObject({id:spec.id,names:{'zh-CN':spec.name+'二'},revision:2});
  });
}

for(const config of [
  {name:'channel', create:'newChannel',data:{amounts:'1,2'},expected:{amounts_minor:[100,200]}},
  {name:'offer',create:'newOffer',data:{price:'12.50',points:'120',valid:'7'},expected:{amount_minor:1250,points:120,valid_seconds:604_800}},
  {name:'rule',create:'newRule',data:{points:'25',period:'7',limit:'3'},expected:{points:25,period_seconds:604_800}},
]){
  test('billing config saves '+config.name+' and retains its versioned database representation',async({page})=>{
    await signIn(page,'reviewer');
    await page.goto(adminPage('/billing/config'));
    await btn(page,labels.billing.config[config.create]).click();
    const drawer=page.locator('.ant-drawer-content:visible');
    await drawer.locator('#billing-config-id').fill('manual-sweep-'+config.name);
    for(const [key,value] of Object.entries(config.data)){
      await drawer.locator('#billing-config-'+key).fill(value);
    }
    const saved=page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname.includes('/billing/'));
    await btn(drawer,labels.common.save).click();
    const response=await saved; expect(response.ok()).toBe(true);
    const state=await fixture('configured-data');
    expect(state[config.name]).toMatchObject(config.expected);
    await page.reload();
    await expect(page.getByRole('row').filter({hasText:'manual-sweep-'+config.name})).toBeVisible();
  });
}
