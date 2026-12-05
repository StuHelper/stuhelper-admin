import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? '18786'}`;
const endpoint = '**/api/v1/qq-binding/admin/code-guide/bots';
const translations = (locale, catalogue) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${catalogue}.json`, 'utf8'));

test('publishes reply settings for a selected OneBot and retries the original request', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = translations(locale, 'qqReplies');
  const { common } = translations(locale, 'page');
  await schoolSession(page);
  await fixture(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['qq-binding.manage', 'qq-binding.bot-replies.manage'] },
  }));
  const items = [
    { bot_id: '100010001', display_name: 'Fixture verification bot', revision: 2, replies: false, reply_messages: {} },
    { bot_id: '100010002', display_name: '', revision: 1, replies: false, reply_messages: {} },
  ];
  const defaults = { 'en-US': { conflict_with_ref: 'Default case {ref}.' } };
  const writes = [];
  let allowed = true;
  await page.route('**/api/v1/qq-binding/admin/bot-replies/bots', async (route) => {
    if (!allowed) return route.fulfill({ status: 403, json: { code: 'qq_binding_forbidden' } });
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { items, defaults } });
    const body = request.postDataJSON();
    writes.push({ body, key: request.headers()['idempotency-key'] });
    const item = items.find(candidate => candidate.bot_id === body.bot_id);
    if (writes.length === 1) {
      Object.assign(item, body, { revision: body.revision + 1 });
      return route.abort('failed');
    }
    return route.fulfill({ json: item });
  });
  await page.goto(`${base}/qq-binding?lang=${locale}`);
  const card = page.getByTestId('qq-bot-replies');
  const bot = card.locator('#qq-reply-bot');
  const selectBot = card.locator('.ant-select').filter({ has: page.locator('#qq-reply-bot') });
  await selectBot.locator('.ant-select-selector').click();
  await bot.fill('Fixture verification');
  await page.locator('.ant-select-dropdown:visible').getByTitle('Fixture verification bot', { exact: true }).click();
  const message = card.getByLabel(labels.message, { exact: true });
  const save = card.getByRole('button', { name: common.save, exact: true });
  await expect(save).toBeDisabled();
  await card.getByLabel(labels.language, { exact: true }).selectOption('en-US');
  await message.fill('Invalid reference {ref}');
  await expect(card.getByText(labels.referenceInvalid.replace('{token}', '{ref}'), { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await message.clear();
  await card.getByLabel(labels.outcome, { exact: true }).selectOption('conflict_with_ref');
  await expect(message).toHaveAttribute('placeholder', 'Default case {ref}.');
  await message.fill('Contact support with case {ref}.');
  const toggle = card.getByRole('switch', { name: labels.enabled, exact: true });
  await toggle.click();
  await save.click();
  await card.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(card.getByRole('status')).toContainText(common.saved);
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual({ body: { bot_id: '100010001', revision: 2, replies: true,
    reply_messages: { 'en-US': { conflict_with_ref: 'Contact support with case {ref}.' } },
  }, key: expect.stringMatching(/^[\da-f-]{36}$/iu) });
  expect(writes[1]).toEqual(writes[0]);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const screenshots = process.env.STUHELPER_QQ_REPLY_SCREENSHOTS;
  if (screenshots) {
    await save.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${screenshots}/qq-replies-${info.project.name}.png`, animations: 'disabled' });
  }
  allowed = false;
  await toggle.click();
  await save.click();
  await expect(card).toHaveCount(0);
});

async function fixture(page) {
  const state = {
    allowed: true,
    items: [
      { bot_id: '100010001', display_name: 'Fixture verification bot', revision: 2 },
      { bot_id: '100010002', display_name: '', revision: 0 },
    ],
    writes: [],
  };
  await page.route('**/api/v1/qq-binding/admin/settings', route => route.fulfill({ json: { number_mode: 'code', revision: 1 } }));
  await page.route('**/api/v1/qq-binding/admin/connect-settings', route => route.fulfill({ json: { enabled: true, available: true, revision: 1 } }));
  await page.route(endpoint, async route => {
    if (!state.allowed) return route.fulfill({ status: 403, json: { code: 'qq_binding_forbidden' } });
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { items: state.items } });
    const body = request.postDataJSON();
    state.writes.push({ body, key: request.headers()['idempotency-key'] });
    const item = state.items.find(candidate => candidate.bot_id === body.bot_id);
    if (item.revision !== body.revision) return route.fulfill({ status: 409, json: { code: 'qq_binding_revision_conflict' } });
    Object.assign(item, { display_name: body.display_name, revision: item.revision + 1 });
    return route.fulfill({ json: item });
  });
  return state;
}

test('edits the selected configured bot name and reloads its published value', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = translations(locale, 'qqCodeGuide');
  const { common } = translations(locale, 'page');
  const state = await fixture(page);
  await page.goto(`${base}/qq-binding?lang=${locale}`);
  const card = page.getByTestId('qq-code-guide-bots');
  const bots = card.getByLabel(labels.bot, { exact: true });
  const name = card.getByLabel(labels.name, { exact: true });
  const save = card.getByRole('button', { name: common.save, exact: true });
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  await expect(name).toHaveValue('Fixture verification bot');
  await bots.selectOption('100010002');
  await expect(name).toHaveValue('');
  await expect(save).toBeDisabled();
  await name.fill('التحقق');
  await save.click();
  await expect(card.getByText(labels.saved, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ body: { bot_id: '100010002', display_name: 'التحقق', revision: 0 }, key: expect.any(String) }]);
  await page.reload();
  await bots.selectOption('100010002');
  await expect(name).toHaveValue('التحقق');
});

test('keeps the draft after an intervening publication and uses the newly loaded revision', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = translations(locale, 'qqCodeGuide');
  const { common, errors } = translations(locale, 'page');
  const state = await fixture(page);
  await page.goto(`${base}/qq-binding?lang=${locale}`);
  const card = page.getByTestId('qq-code-guide-bots');
  const name = card.getByLabel(labels.name, { exact: true });
  await name.fill('My draft');
  state.items[0].revision++;
  state.items[0].display_name = 'Published elsewhere';
  const save = card.getByRole('button', { name: common.save, exact: true });
  await save.click();
  await expect(card.getByText(errors.conflict, { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await card.getByRole('button', { name: common.reloadCompare, exact: true }).click();
  await expect(name).toHaveValue('My draft');
  await expect(card.locator('option:checked')).toHaveText('Published elsewhere (100010001)');
  await save.click();
  await expect(card.getByText(labels.saved, { exact: true })).toBeVisible();
  expect(state.writes.map(entry => entry.body.revision)).toEqual([2, 3]);
});

test('removes configured bot options and clears the draft after authorization is revoked', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = translations(locale, 'qqCodeGuide');
  const { common } = translations(locale, 'page');
  const state = await fixture(page);
  await page.goto(`${base}/qq-binding?lang=${locale}`);
  const card = page.getByTestId('qq-code-guide-bots');
  await card.getByLabel(labels.name, { exact: true }).fill('Hidden draft');
  state.allowed = false;
  await card.getByRole('button', { name: common.save, exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(card).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test('a reply-policy operator has no binding management controls', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  await schoolSession(page);
  await fixture(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['qq-binding.bot-replies.manage'] },
  }));
  await page.route('**/api/v1/qq-binding/admin/settings', route => route.fulfill({
    status: 403, json: { code: 'qq_binding_forbidden' },
  }));
  await page.route('**/api/v1/qq-binding/admin/bot-replies/bots', route => route.fulfill({
    json: { items: [{ bot_id: '100010001', display_name: 'Verification bot', revision: 2, replies: true, reply_messages: {} }], defaults: {} },
  }));
  await page.goto(`${base}/qq-binding?lang=${locale}`);
  await expect(page.getByTestId('qq-bot-replies').getByRole('switch')).toBeChecked();
  await expect(page.locator('#qq-binding-owner')).toHaveCount(0);
  await expect(page.locator('#qq-conflict-reference')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a reply template conflict preserves other published edits and the current draft', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const labels = translations(locale, 'qqReplies');
  const { common } = translations(locale, 'page');
  await schoolSession(page);
  await fixture(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['qq-binding.manage', 'qq-binding.bot-replies.manage'] },
  }));
  const item = { bot_id: '100010001', display_name: 'Verification bot', revision: 2, replies: false,
    reply_messages: { 'en-US': { notice: 'Original privacy notice.' } } };
  const writes = [];
  await page.route('**/api/v1/qq-binding/admin/bot-replies/bots', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [item], defaults: {} } });
    const body = route.request().postDataJSON();
    writes.push(body);
    if (writes.length === 1) {
      item.revision++;
      item.reply_messages['en-US'].notice = 'Updated privacy notice.';
      return route.fulfill({ status: 409, json: { code: 'qq_binding_revision_conflict' } });
    }
    Object.assign(item, body, { revision: item.revision + 1 });
    return route.fulfill({ json: item });
  });
  await page.goto(`${base}/qq-binding?lang=${locale}`);
  const card = page.getByTestId('qq-bot-replies');
  await card.getByLabel(labels.language, { exact: true }).selectOption('en-US');
  const message = card.getByLabel(labels.message, { exact: true });
  const save = card.getByRole('button', { name: common.save, exact: true });
  await message.fill('Verification succeeded.');
  await save.click();
  await card.getByRole('button', { name: common.reloadCompare, exact: true }).click();
  await expect(message).toHaveValue('Verification succeeded.');
  await save.click();
  await expect(card.getByRole('status')).toContainText(common.saved);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual({
    bot_id: item.bot_id, revision: 3, replies: false,
    reply_messages: { 'en-US': { notice: 'Updated privacy notice.', success: 'Verification succeeded.' } },
  });
});
