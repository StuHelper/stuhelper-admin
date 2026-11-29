import { expect,test } from 'playwright/test';

import { fixture } from './fixture.mjs';
import { adminPage,signIn } from './session.mjs';

for(const field of [
  { page:'/moderation/policies', input:'#policyview-field-2', endpoint:'/api/v1/moderation/policies', key:'blocked', value:'合成关键词' },
  { page:'/moderation/presentation', input:'#presentation-zh-CN-0-0', endpoint:'/api/v1/reviews/admin/presentation', key:'label', value:'合成评分维度' },
]){
  test(field.page+' saves a school-specific setting and reloads its stored value',async({page})=>{
    await signIn(page,'reviewer');
    await page.goto(adminPage(field.page));
    const input=page.locator(field.input);
    await expect(input).toBeVisible();
    await input.fill(field.value);
    const response=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname===field.endpoint);
    await page.getByRole('button',{name:'保存',exact:true}).click();
    const saved=await response;
    expect(saved.status()).toBe(200);
    expect(await fixture('editor-config')).toMatchObject({[field.key]:field.value});
    await page.reload();
    await expect(input).toHaveValue(field.value);
  });
}
