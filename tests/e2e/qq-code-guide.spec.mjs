import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? '18786'}`;
const endpoint = '**/api/v1/qq-binding/admin/code-guide/bots';
const translations = (locale, catalogue) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/${catalogue}.json`, 'utf8'));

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
