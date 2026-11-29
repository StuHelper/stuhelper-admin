import fs from 'node:fs/promises';
import process from 'node:process';

import { expect, test } from 'playwright/test';

import { fixture } from './fixture.mjs';
import { adminPage, signIn } from './session.mjs';

test('synthetic administrator signs in through the isolated Casdoor and reaches the queue', async ({
  page,
}) => {
  await signIn(page, 'reviewer');
  const result = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/v1/moderation/tasks',
  );
  await page.goto(adminPage('/moderation/queue'));
  const tasks = await result;
  expect(tasks.status()).toBe(200);
  expect(await tasks.json()).toEqual([]);
});

test('inventory every Admin menu against the isolated backend', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, 'reviewer');
  await fixture('enable-event-operator', 'POST');
  const menus = await fs.readFile('apps/web-antd/src/menus.ts', 'utf8');
  const routes = [
    ...menus.matchAll(/\{ name: 'page\.[^']+', path: '([^']+)'/g),
  ].map((match) => match[1]);
  expect(routes.length).toBeGreaterThan(0);
  let observation;
  const endpoint = (request) => new URL(request.url()).pathname;
  page.on('console', (msg) => {
    if (observation && msg.type() === 'error')
      observation.console.push(
        msg
          .text()
          .replaceAll(/https?:\/\/\S+/g, '[url]')
          .slice(0, 180),
      );
  });
  page.on('pageerror', (error) => {
    if (observation) observation.exceptions.push(error.name);
  });
  page.on('requestfailed', (request) => {
    if (observation && request.failure()?.errorText !== 'net::ERR_ABORTED')
      observation.failed.push([
        request.method(),
        endpoint(request),
        request.failure()?.errorText,
      ]);
  });
  page.on('response', (response) => {
    if (observation && (endpoint(response).startsWith('/api/') || response.status() >= 400))
      observation.responses.push([
        response.request().method(),
        endpoint(response),
        response.status(),
      ]);
  });
  const rows = [];
  for (const route of routes) {
    observation = undefined;
    await page.goto('about:blank');
    observation = {
      route,
      console: [],
      exceptions: [],
      failed: [],
      responses: [],
      alerts: [],
    };
    await page.goto(adminPage(route));
    await page.waitForLoadState('networkidle', { timeout: 10_000 });
    observation.title = await page.locator('h1').allTextContents();
    observation.alerts = await page
      .locator('.ant-alert-error:visible')
      .allTextContents();
    observation.empty = await page.locator('.ant-empty:visible').count();
    rows.push(observation);
  }
  observation = undefined;
  await fs.writeFile(
    process.env.ADMIN_SWEEP_REPORT,
    JSON.stringify(rows, null, 2) + '\n',
  );
  const faults = rows.filter(
    (row) =>
      row.title.length === 0 ||
      row.alerts.length ||
      row.console.length ||
      row.exceptions.length ||
      row.failed.length ||
      row.responses.some((response) => response[2] >= 400),
  );
  expect(
    faults.map((row) => row.route),
    'pages with errors (details in the sweep report)',
  ).toEqual([]);
});



test('seven published course reviews open with their catalog teacher and a decision changes the stored task and review', async ({
  page,
}) => {
  await signIn(page, 'reviewer');
  const sessionResponse = await page.request.get('/api/v1/auth/session');
  const { csrf_token: csrf } = await sessionResponse.json();
  const school = await page.request.put(
    '/api/v1/admin/verification/schools/school',
    {
      headers: {
        Origin: 'http://127.0.0.1:18852',
        'X-CSRF-Token': csrf,
        'Idempotency-Key': 'manual-sweep-school',
      },
      data: {
        id: 'school',
        name: '隔离验收学校',
        enabled: true,
        methods: ['manual_material_review'],
        notice_version: 'v1',
        newcomer_days: 90,
        material_types: ['student_card'],
        revision: 0,
      },
    },
  );
  expect(school.status()).toBe(200);
  test.setTimeout(240_000);
  expect(await fixture('admin-review-seed', 'POST')).toEqual({ reviews: 7 });
  const stored = await fixture('admin-review-state');
  expect(stored.waiting).toBe(7);
  await page.goto(adminPage('/moderation/queue'));
  const open = page.getByRole('button', { name: '处理', exact: true });
  await expect(open).toHaveCount(7);
  const drawer = page.locator('.ant-drawer-content:visible');
  // Reviewing an entry does not confer access to the school's public teaching roster.
  const options = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/catalog/objects' && new URL(r.url()).searchParams.get('kind')==='teacher');
  await open.first().click();
  const refused=await options;
  expect(refused.status()).toBe(403);
  await expect(drawer.getByText('用于隔离审核验收的课程评价。',{exact:true}).first()).toBeVisible();
  await expect(drawer.locator('.ant-alert-warning')).toBeVisible();
  await drawer.locator('.ant-drawer-close').click();
  expect(await fixture('school-eligibility','POST')).toEqual({eligible:true});
  for (let i = 0; i < 7; i++) {
    const detail = page.waitForResponse((response) =>
      /\/reviews\/admin\/entries\/sweep-review-\d+$/.test(
        new URL(response.url()).pathname,
      ),
    );
    await open.nth(i).click();
    const detailResponse = await detail;
    expect(detailResponse.status()).toBe(200);
    await expect(
      drawer.getByText('用于隔离审核验收的课程评价。', { exact: true }).first(),
    ).toBeVisible();
    await expect(
      drawer.getByText('验收教师', { exact: true }).first(),
    ).toBeVisible();
    if (i < 6) await drawer.locator('.ant-drawer-close').click();
  }
  const messages = JSON.parse(
    await fs.readFile(
      'apps/web-antd/src/locales/langs/zh-CN/page.json',
      'utf8',
    ),
  ).moderation;
  await drawer.locator('.ant-select').first().click();
  await page
    .locator('.ant-select-dropdown:visible')
    .getByText(messages.actions.hide, { exact: true })
    .click();
  await drawer
    .getByLabel(messages.reason, { exact: true })
    .fill('合成验收下架');
  const result = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/decisions'),
  );
  await drawer
    .getByRole('button', { name: messages.applyDecision, exact: true })
    .click();
  const resultResponse = await result;
  expect(resultResponse.status()).toBe(200);
  await expect
    .poll(() => fixture('admin-review-state'), { timeout: 30_000 })
    .toEqual({ waiting: 6, decided: 0, applied: 1, hidden: 1 });
  // A preview must not change either table. Applying the batch once changes two.
  await page.goto(adminPage('/moderation/queue'));
  const queuedRows = page.locator('tbody tr').filter({hasText:'按学校审核规则送审'});
  await queuedRows.nth(0).getByRole('checkbox').check();
  await queuedRows.nth(1).getByRole('checkbox').check();
  const batchReason = page.locator('#moderationview-field-6');
  const preview = page.getByRole('button', {name: messages.previewBatch,exact:true});
  await expect(preview).toBeDisabled();
  await batchReason.fill('合成批量下架');
  const previewed = page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/batch-preview'));
  await preview.click();
  const previewedResponse = await previewed;
  expect(previewedResponse.ok()).toBe(true);
  expect(await fixture('admin-review-state')).toEqual({waiting:6,decided:0,applied:1,hidden:1});
  const applied = page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/tasks/batch'));
  await page.getByRole('button',{name:messages.applyBatch,exact:true}).click();
  const appliedResponse = await applied;
  expect(appliedResponse.ok()).toBe(true);
  await expect.poll(()=>fixture('admin-review-state'),{timeout:30_000}).toEqual({waiting:4,decided:0,applied:3,hidden:3});

  const flags=await fixture('review-flags');
  const id=Object.keys(flags).find(key=>flags[key].state==='hidden');
  expect(id).toBeTruthy();
  const title='合成评价 '+id.split('-').at(-1);
  const common=JSON.parse(await fs.readFile('apps/web-antd/src/locales/langs/zh-CN/page.json','utf8')).common;
  for (const [action, expected] of [
    ['restore',{state:'published'}],['feature',{featured:true}],['unfeature',{featured:false}],
    ['edit',{body:'隔离环境审核后修正。'}],['delete',{state:'deleted'}],
  ]) {
    await test.step(action,async()=>{
      await page.goto(adminPage('/moderation/content'));
      const row=page.getByRole('row').filter({hasText:title});
      await row.getByRole('button',{name:common.open,exact:true}).click();
      await drawer.locator('#decisionpanel-field-1').click();
      await page.locator('.ant-select-dropdown:visible').getByText(messages.actions[action],{exact:true}).click();
      if(action==='edit') await drawer.locator('#decisionpanel-field-3').fill(expected.body);
      await drawer.getByLabel(messages.reason,{exact:true}).fill('合成内容处理 '+action);
      const confirmed=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/decisions') && r.request().method()==='POST');
      await drawer.getByRole('button',{name:messages.applyDecision,exact:true}).click();
      const confirmedResponse = await confirmed;
      expect(confirmedResponse.ok()).toBe(true);
      await expect.poll(async()=>{const state=await fixture('review-flags');return state[id];},{timeout:30_000}).toMatchObject(expected);
    });
  }
});

test('session policy persists the saved values and refuses an ordinary member', async ({
  browser,
  page,
}) => {
  await signIn(page, 'reviewer');
  const previous = await fixture('admin-system-state');
  await page.goto(adminPage('/system/sessions'));
  const save = page.locator('form').first().locator('button[type=submit]');
  const input = page.locator('#session-review');
  await expect(input).toHaveValue(String(previous.interval));
  await input.fill('1');
  await save.click();
  expect(
    await input.evaluate((element) => element.validity.rangeUnderflow),
  ).toBe(true);
  expect(await fixture('admin-system-state')).toEqual(previous);
  await input.fill('19');
  await page.locator('#session-grace').fill('7');
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === 'PUT' &&
      new URL(r.url()).pathname === '/api/v1/admin/session-policy',
  );
  await save.click();
  const savedResponse = await saved;
  expect(savedResponse.status()).toBe(200);
  const updated = await fixture('admin-system-state');
  expect(updated).toMatchObject({
    interval: 19,
    grace: 7,
    revision: previous.revision + 1,
  });
  await page.reload();
  await expect(input).toHaveValue('19');
  const member = await browser.newContext({
    baseURL: 'http://127.0.0.1:18852',
    ignoreHTTPSErrors: true,
  });
  try {
    const denied = await member.newPage();
    await signIn(denied, 'member');
    const refusal = denied.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v1/admin/session-policy',
    );
    await denied.goto(adminPage('/system/sessions'));
    const refusalResponse = await refusal;
    expect(refusalResponse.status()).toBe(403);
    await expect(denied.locator('[role=alert]').first()).toBeVisible();
    expect(await fixture('admin-system-state')).toEqual(updated);
    const beforeRevoke = await fixture('member-authorization');
    expect(beforeRevoke.sessions).toBeGreaterThan(0);
    const subject = page.locator('#session-subject');
    await subject.fill(beforeRevoke.sessionSubject);
    const revoke = page.locator('form').last().getByRole('button');
    await expect(revoke).toBeDisabled();
    await page.getByRole('checkbox').check();
    const revoked = page.waitForResponse(r => r.request().method()==='POST' && new URL(r.url()).pathname==='/api/v1/admin/sessions/revoke');
    await revoke.click();
    const reply = await revoked;
    expect(reply.status()).toBe(200);
    expect(await fixture('member-authorization')).toMatchObject({sessions:0,revocations:beforeRevoke.revocations+1});
    const expired = await member.request.get('/api/v1/auth/session');
    expect(expired.status()).toBe(401);
    const operator = await page.request.get('/api/v1/auth/session');
    expect(operator.status()).toBe(200);

  } finally {
    await member.close();
  }
});

test('legal variables validate, create, edit and delete with database readback', async ({
  page,
}) => {
  const texts = JSON.parse(
    await fs.readFile(
      'apps/web-antd/src/locales/langs/zh-CN/page.json',
      'utf8',
    ),
  );
  const common = texts.common;
    const copy = texts.legal.variables;
  await signIn(page, 'reviewer');
  await page.goto(adminPage('/system/legal/variables'));
  const stored = await fixture('admin-system-state');
  expect(stored.variables).toBe(0);
  const button = (root, name) =>
    root.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button(page, copy.newVariable).click();
  await dialog.getByLabel(copy.key, { exact: true }).fill('INVALID KEY');
  await dialog.getByLabel(copy.description, { exact: true }).fill('合成变量');
  await dialog.getByLabel(copy.value, { exact: true }).fill('值一');
  await button(dialog, common.save).click();
  await expect(dialog.locator('[aria-invalid=true]').first()).toBeVisible();
  await dialog.getByLabel(copy.key, { exact: true }).fill('sweep_label');
  async function submit(method, label) {
    const result = page.waitForResponse(
      (r) =>
        r.request().method() === method &&
        new URL(r.url()).pathname.includes('/admin/legal/variables'),
    );
    await button(dialog, label).click();
    const resultResponse = await result;
    expect(resultResponse.ok()).toBe(true);
    await expect(dialog).toHaveCount(0);
  }
  await submit('POST', common.save);
  expect(await fixture('admin-system-state')).toMatchObject({
    variables: 1,
    value: '值一',
  });
  const row = page
    .locator('article')
    .filter({
      has: page.getByRole('heading', { name: 'sweep_label', exact: true }),
    });
  await button(row, common.edit).click();
  await dialog.getByLabel(copy.value, { exact: true }).fill('值二');
  await submit('PUT', common.save);
  expect(await fixture('admin-system-state')).toMatchObject({
    variables: 1,
    value: '值二',
  });
  await button(row, copy.deleteVariable).click();
  await submit('DELETE', copy.deleteVariable);
  expect(await fixture('admin-system-state')).toMatchObject({
    variables: 0,
    value: '',
  });
  await expect(row).toHaveCount(0);
});

test('event retry uses the explicit synthetic operator grant and records one retry', async ({
  page,
}) => {
  const labels = JSON.parse(
    await fs.readFile(
      'apps/web-antd/src/locales/langs/zh-CN/page.json',
      'utf8',
    ),
  );
  await signIn(page, 'reviewer');
  await fixture('enable-event-operator', 'POST');
  expect(await fixture('manual-event', 'POST')).toEqual({
    pending: 1,
    audited: 0,
  });
  await page.goto(adminPage('/system/event-retries'));
  const row = page.getByRole('row').filter({ hasText: 'sweep-manual' });
  const result = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      new URL(r.url()).pathname === '/api/v1/admin/event-retries',
  );
  await row.getByRole('button', { name: labels.common.retry }).click();
  const resultResponse = await result;
  expect(resultResponse.ok()).toBe(true);
  await expect(row).toHaveCount(0);
  expect(await fixture('manual-event')).toEqual({ pending: 0, audited: 1 });
});

test('feedback enters through IMAP and a saved note and SMTP reply survive reload', async ({
  page,
}) => {
  const { feedback: text } = JSON.parse(
    await fs.readFile(
      'apps/web-antd/src/locales/langs/zh-CN/page.json',
      'utf8',
    ),
  );
  await signIn(page, 'reviewer');
  expect(await fixture('mail-state')).toEqual({ messages: 0, smtp: 0 });
  await fixture('mail-seed', 'POST');
  await expect
    .poll(() => fixture('mail-state'), { timeout: 45_000 })
    .toEqual({ messages: 1, smtp: 0 });
  await page.goto(adminPage('/moderation/feedback'));
  const item = page
    .getByRole('button')
    .filter({ hasText: 'Synthetic feedback' });
  await item.click();
  await page.getByLabel(text.note, { exact: true }).fill('Synthetic note');
  const patch = page.waitForResponse(
    (r) =>
      r.request().method() === 'PATCH' &&
      new URL(r.url()).pathname.includes('/moderation/feedback/'),
  );
  await page.getByRole('button', { name: text.save, exact: true }).click();
  const patchResponse = await patch;
  expect(patchResponse.status()).toBe(200);
  await page.reload();
  await item.click();
  await expect(page.getByLabel(text.note, { exact: true })).toHaveValue(
    'Synthetic note',
  );
  await page.getByLabel(text.reply, { exact: true }).fill('Synthetic reply');
  const reply = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      new URL(r.url()).pathname.includes('/moderation/feedback/'),
  );
  await page.getByRole('button', { name: text.send, exact: true }).click();
  const replyResponse = await reply;
  expect(replyResponse.ok()).toBe(true);
  expect(await fixture('mail-state')).toEqual({ messages: 1, smtp: 1 });
});
