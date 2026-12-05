import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';
const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const fixture=()=>({id:'case-one',sender:'sender@example.test',subject:'Synthetic feedback',body:'<script>window.injected=true</script> Evidence',authentication_results:'untrusted.example; spf=pass',suspicious:true,state:'new',assignee:'',note:'',revision:1,received_at:'2026-11-15T00:00:00Z',closed_at:null,attachments:[{id:'one',name:'proof.txt',content_type:'text/plain',size:5,status:'stored'}],replies:[]});
test.beforeEach(async({page})=>{await schoolSession(page);await page.route('**/api/v1/system/capabilities',route=>route.fulfill({json:{api_version:1,capabilities:['moderation.tasks', 'moderation.feedback']}}));});
test('feedback preserves pending writes and reply identity across retry',async({page},info)=>{
 const text=JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`,'utf8')).feedback;
 let message=fixture();const replyKeys=[];let outage=true;const operations=[];
 await page.route('**/api/v1/moderation/feedback**',async route=>{
  const request=route.request();const path=new URL(request.url()).pathname;
  if(path.endsWith('/attachments/one'))return route.fulfill({body:'proof',headers:{'content-type':'application/octet-stream'}});
  if(path.endsWith('/replies')){
   replyKeys.push(request.headers()['idempotency-key']);
   if(outage){outage=false;return route.fulfill({status:503,json:{code:'unavailable'}})}
   const reply={id:'reply-one',body:request.postDataJSON().body,actor:'operator',state:'unknown',created_at:'2026-11-15T01:00:00Z'};message.replies=[reply];return route.fulfill({json:reply});
  }
  if(request.method()==='PATCH'){
   operations.push('save');
   message={...message,...request.postDataJSON(),revision:message.revision+1,assignee:'operator'};
   return route.fulfill({json:{id:message.id,revision:message.revision,state:message.state}});
  }
  if(path.endsWith('/case-one'))operations.push('read');
  return route.fulfill({json:path.endsWith('/case-one')?message:{items:[message],next_cursor:''}});
 });
 await page.goto(`${base}/moderation/feedback?lang=${info.project.metadata.locale}`);
 await page.getByRole('button').filter({hasText:'Synthetic feedback'}).click();
 await expect(page.getByText(text.suspiciousHelp)).toBeVisible();
 expect(await page.evaluate(()=>window.injected)).toBeUndefined();
 await page.getByLabel(text.note,{exact:true}).fill('Internal evidence');
 await page.getByRole('combobox',{name:text.state,exact:true}).press('ArrowDown');
 await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(text.processing,{exact:true}).click();
 await page.getByRole('button',{name:text.save,exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:text.saved})).toBeVisible();
 expect(operations).toEqual(['read','save','read']);
 await page.getByLabel(text.reply,{exact:true}).fill('Synthetic reply');
 await page.getByRole('button',{name:text.send,exact:true}).click();
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByLabel(text.reply,{exact:true})).toHaveValue('Synthetic reply');
 await expect(page.getByLabel(text.reply,{exact:true})).toBeDisabled();
 await page.getByRole('button',{name:text.retry,exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:text.unknown})).toBeVisible();
 expect(replyKeys).toHaveLength(2);expect(replyKeys[0]).toBe(replyKeys[1]);
 await expect(page.getByLabel(text.reply,{exact:true})).toHaveValue('');
 if(info.project.metadata.locale==='ar-EG')await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('feedback.png'),fullPage:true});
});
test('feedback clears private mail after permission revocation',async({page},info)=>{
 let denied=false;const text=JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`,'utf8')).feedback;
 await page.route('**/api/v1/moderation/feedback**',route=>denied?route.fulfill({status:403,json:{code:'forbidden'}}):route.fulfill({json:route.request().url().includes('/case-one')?fixture():{items:[fixture()],next_cursor:''}}));
 await page.goto(`${base}/moderation/feedback?lang=${info.project.metadata.locale}`);await page.getByRole('button').filter({hasText:'Synthetic feedback'}).click();
 await expect(page.getByText('sender@example.test',{exact:false}).last()).toBeVisible();denied=true;await page.getByRole('button',{name:text.refresh,exact:true}).click();
 await expect(page.getByText('sender@example.test',{exact:false})).toHaveCount(0);await expect(page.getByRole('alert')).toBeVisible();
});

test('feedback reply refresh cannot overwrite another operators note with a newer revision', async ({ page }, info) => {
  const text = JSON.parse(fs.readFileSync('apps/web-antd/src/locales/langs/' + info.project.metadata.locale + '/page.json', 'utf8')).feedback;
  let message = fixture(); const writes = [];
  await page.route('**/api/v1/moderation/feedback**', async route => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    if (request.method() === 'POST') {
      const reply = { id: 'reply', actor: 'operator', body: request.postDataJSON().body, state: 'sent', created_at: message.received_at };
      message = { ...message, revision: 3, note: 'Other operator note', state: 'processing', replies: [reply] };
      return route.fulfill({ json: reply });
    }
    if (request.method() === 'PATCH') { writes.push(request.postDataJSON()); return route.fulfill({ status: 409, json: { code: 'conflict' } }); }
    return route.fulfill({ json: path.endsWith('/case-one') ? message : { items: [message], next_cursor: '' } });
  });
  await page.goto(base + '/moderation/feedback?lang=' + info.project.metadata.locale);
  await page.getByRole('button').filter({ hasText: 'Synthetic feedback' }).click();
  await page.getByLabel(text.note, { exact: true }).fill('My unsaved note');
  await page.getByLabel(text.reply, { exact: true }).fill('Reply');
  await page.getByRole('button', { name: text.send, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: text.sent })).toBeVisible();
  await expect(page.getByLabel(text.note, { exact: true })).toHaveValue('My unsaved note');
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(writes).toEqual([{ revision: 1, state: 'new', note: 'My unsaved note' }]);
  expect(message.note).toBe('Other operator note');
});

test('feedback known rejections preserve editable drafts and issue new request keys', async ({ page }, info) => {
  const text = JSON.parse(fs.readFileSync('apps/web-antd/src/locales/langs/' + info.project.metadata.locale + '/page.json', 'utf8')).feedback;
  const keys = []; let replyStatus = 400; let updateStatus = 400;
  await page.route('**/api/v1/moderation/feedback**', route => {
    const request = route.request();
    if (request.method() === 'POST') { keys.push(request.headers()['idempotency-key']); return route.fulfill({ status: replyStatus, json: {} }); }
    if (request.method() === 'PATCH') { keys.push(request.headers()['idempotency-key']); return route.fulfill({ status: updateStatus, json: {} }); }
    return route.fulfill({ json: new URL(request.url()).pathname.endsWith('/case-one') ? fixture() : { items: [fixture()], next_cursor: '' } });
  });
  await page.goto(base + '/moderation/feedback?lang=' + info.project.metadata.locale);
  await page.getByRole('button').filter({ hasText: 'Synthetic feedback' }).click();
  for (const status of [400, 404, 409]) {
    replyStatus = status;
    await page.getByLabel(text.reply, { exact: true }).fill('Reply draft ' + status);
    await page.getByRole('button', { name: text.send, exact: true }).click();
    await expect(page.getByLabel(text.reply, { exact: true })).toBeEnabled();
    await expect(page.getByLabel(text.reply, { exact: true })).toHaveValue('Reply draft ' + status);
  }
  for (const status of [400, 404, 409]) {
    updateStatus = status;
    await page.getByLabel(text.note, { exact: true }).fill('Note draft ' + status);
    await page.getByRole('button', { name: text.save, exact: true }).click();
    await expect(page.getByLabel(text.note, { exact: true })).toBeEnabled();
    await expect(page.getByLabel(text.note, { exact: true })).toHaveValue('Note draft ' + status);
  }
  expect(new Set(keys).size).toBe(6);
});

test('feedback opens and updates a detail whose escaped replies exceed the default JSON limit', async ({ page }, info) => {
  const text = JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8')).feedback;
  const replyBody = '<'.repeat(20_000);
  let message = { ...fixture(), replies: Array.from({ length: 40 }, (_, index) => ({ id: `reply-${index}`, body: replyBody, actor: 'operator', state: 'sent', created_at: '2026-11-15T01:00:00Z' })) };
  await page.route('**/api/v1/moderation/feedback**', async route => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      message = { ...message, ...request.postDataJSON(), revision: message.revision + 1 };
      return route.fulfill({ json: { id: message.id, revision: message.revision, state: message.state } });
    }
    const detail = new URL(request.url()).pathname.endsWith('/case-one');
    const value = detail ? message : { items: [{ ...message, body: '', replies: [], attachments: [] }], next_cursor: '' };
    const body = JSON.stringify(value).replaceAll('<', String.raw`\u003c`);
    if (detail) expect(body.length).toBeGreaterThan(4 * 1024 * 1024);
    await route.fulfill({ contentType: 'application/json', body });
  });
  await page.goto(`${base}/moderation/feedback?lang=${info.project.metadata.locale}`);
  await page.getByRole('button').filter({ hasText: 'Synthetic feedback' }).click();
  await expect(page.getByText(replyBody, { exact: true })).toHaveCount(40);
  await page.getByLabel(text.note, { exact: true }).fill('Updated without losing reply history');
  await page.getByRole('button', { name: text.save, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: text.saved })).toBeVisible();
  await expect(page.getByText(replyBody, { exact: true })).toHaveCount(40);
});

test('feedback filters the queue and claims, transfers, unassigns and associates a ticket', async ({ page }, info) => {
  const { feedback: labels, userSearch } = JSON.parse(fs.readFileSync('apps/web-antd/src/locales/langs/' + info.project.metadata.locale + '/page.json', 'utf8'));
  let message = fixture();
  const queries = [];
  const writes = [];
  await page.route('**/api/v1/information-query/users/search', route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'selector', query: 'Second operator' });
    return route.fulfill({ json: { has_more: false, items: [{ account: 'second-operator', nickname: 'Second operator', short_id: 'U000002' }] } });
  });
  await page.route('**/api/v1/admin/school-options**', route => {
    expect(new URL(route.request().url()).searchParams.get('capability')).toBe('moderation.manage');
    return route.fulfill({ json: { default_school_id: 'school', items: [{ id: 'school', name: 'Demo University' }] } });
  });
  await page.route('**/api/v1/moderation/tasks/page**', route => {
    const school = new URL(route.request().url()).searchParams.get('school_id');
    expect(school).toBe('school');
    const stamp = message.received_at;
    return route.fulfill({ json: { items: [{
      content_kind: 'course', created_at: stamp, id: 'task-123', object_revision: 1, revision: 1, school_id: school,
      state: 'waiting', submission: { evidence: [], kind: 'report', object_id: 'Rv0000000001', reason: 'Synthetic linking evidence' }, updated_at: stamp,
    }], next_cursor: '' } });
  });
  await page.route('**/api/v1/moderation/feedback**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON();
      writes.push(body);
      expect(body.revision).toBe(message.revision);
      message = {
        ...message, ...body, revision: message.revision + 1,
        assignee: body.claim ? 'signed-in-operator' : (body.assignee ?? message.assignee),
      };
      delete message.claim;
      return route.fulfill({ json: { id: message.id, revision: message.revision, state: message.state } });
    }
    if (url.pathname.endsWith('/case-one')) return route.fulfill({ json: message });
    queries.push(Object.fromEntries(url.searchParams));
    const matches = (!url.searchParams.has('assignee') || url.searchParams.get('assignee') === message.assignee) &&
      (!url.searchParams.has('suspicious') || url.searchParams.get('suspicious') === String(message.suspicious));
    return route.fulfill({ json: { items: matches ? [message] : [], next_cursor: '' } });
  });
  await page.goto(base + '/moderation/feedback?lang=' + info.project.metadata.locale);
  async function pick(id, label) {
    const select = page.locator(id);
    // A filter change or saved edit refreshes the queue and temporarily disables the controls.
    await expect(select).toBeEnabled();
    await select.press('ArrowDown');
    await page.locator('.ant-select-dropdown:visible').getByText(label, { exact: true }).click();
  }
  await pick('#feedback-assignee-scope', labels.unassigned);
  await pick('#feedback-suspicious', labels.suspicious);
  await expect.poll(() => queries.at(-1)).toMatchObject({ assignee: '', suspicious: 'true' });
  await page.getByRole('button').filter({ hasText: 'Synthetic feedback' }).click();
  const assignee = page.locator('#feedback-edit-assignee');
  await page.getByRole('button', { name: labels.claim, exact: true }).click();
  await expect(page.getByText(labels.assigned, { exact: true })).toBeVisible();
  await expect(page.getByText('signed-in-operator')).toHaveCount(0);
  await assignee.fill('Second operator');
  await assignee.press('Enter');
  await page.getByRole('button', { name: userSearch.select, exact: true }).click();
  await page.getByRole('button', { name: labels.chooseRelatedTask, exact: true }).click();
  await pick('#feedback-related-task', /Synthetic linking evidence/);
  await page.getByRole('button', { name: labels.save, exact: true }).click();
  await expect.poll(() => message.assignee).toBe('second-operator');
  await expect(page.getByText('second-operator', { exact: true })).toHaveCount(0);
  await expect(page.getByText('task-123', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: labels.unassign, exact: true }).click();
  await page.getByRole('button', { name: labels.unlinkTask, exact: true }).click();
  await page.getByRole('button', { name: labels.save, exact: true }).click();
  await expect.poll(() => message.assignee).toBe('');
  expect(writes).toEqual([
    { revision: 1, state: 'new', note: '', claim: true },
    { revision: 2, state: 'new', note: '', assignee: 'second-operator', related_task_id: 'task-123' },
    { revision: 3, state: 'new', note: '', assignee: '', related_task_id: '' },
  ]);
  expect(message.related_task_id).toBe('');
  await pick('#feedback-assignee-scope', labels.assignee);
  const assigneeFilter = page.locator('#feedback-filter-assignee');
  await assigneeFilter.fill('Second operator');
  await assigneeFilter.press('Enter');
  await page.getByRole('button', { name: userSearch.select, exact: true }).click();
  await expect.poll(() => queries.at(-1)).toMatchObject({ assignee: 'second-operator' });
});
