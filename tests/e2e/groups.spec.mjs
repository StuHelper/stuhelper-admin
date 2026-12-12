import fs from 'node:fs';

import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
function fill(text, values) {
  let out = text;
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value);
  return out;
}
const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? '18786'}`;
const zero = '0001-01-01T00:00:00Z';
const config = { id: 'g1', school: 'school', name: 'Algorithms Q&A', number: '****4821', bot_enabled: true, revision: 3, password_set: false, mode: 'before', require_student: true, require_qq_connect: true, accept_alumni: false, accept_temporary: true, discoverable: true, category: 'course', description: 'Algorithms', password_hint: '', grace_policy_managed: false, grace_seconds: 72 * 3600, reminder_seconds: 24 * 3600, retention_seconds: 7 * 86_400, card_template: '{name}', auto_card: false, dice_sides: 6, mute_probability: 10, mute_seconds: 60, cooldown_seconds: 300, pity: 10, keywords: ['spam'], repeat_threshold: 5, auto_actions: ['warn'], welcome: 'Welcome', rules_template: 'Be kind', check_card: true, remind_card: true, block_links: false, frequency_seconds: 10, frequency_limit: 8, warning_limit: 3 };
const member = { owner: 'user-7', display_label: 'Lin', state: 'grace', deadline: '2026-11-12T00:00:00Z', reminder: zero, password: false, exempt: false, extended: false, failures: 0, last_play: zero, muted_until: zero, id: 'user-7', joined: true };

// Server for group management. Record requests for the write assertions.
async function server(page, options = {}) {
  const state = { groupQueries: [], writes: [] };
  await page.route('**/api/v1/groups**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1/groups', '');
    if (request.method() !== 'GET') {
      const body = request.postDataJSON();
      state.writes.push({ method: request.method(), path, body, key: request.headers()['idempotency-key'] });
      if (path === '/g1' && (options.conflict || body.expected_revision !== config.revision)) return route.fulfill({ status: 409, json: { code: 'groups_conflict' } });
      if (path === '/g1') return route.fulfill({ json: { ...config, ...body, expected_revision: undefined, password: undefined, revision: 4 } });
      return route.fulfill({ json: { id: 'act-1', state: 'unknown', action: body.kind, value: 0, detail: '' } });
    }
    if (path === '') {
      const query = url.searchParams.get('q') ?? '';
      state.groupQueries.push(query);
      const matches = config.name.toLowerCase().includes(query.toLowerCase()) || config.number.includes(query);
      return route.fulfill({ json: { items: matches ? [{ id: 'g1', school: 'school', name: config.name, number: config.number, member_count: 412, bot_enabled: true, require_student: true, pending_count: 2, revision: 3 }] : [], next_cursor: '' } });
    }
    if (path === '/g1') return route.fulfill({ json: config });
    if (path === '/g1/members') return route.fulfill({ json: { items: [member], next_cursor: '' } });
    if (path === '/g1/actions') return route.fulfill({ json: { items: [{ id: 'a1', group: 'g1', actor: { issuer: 'https://id.example', subject: 'admin-1' }, capability: 'groups.manage', command: { kind: 'kick', target: 'user-9' }, state: 'unknown', result: '', created: '2026-11-08T00:00:00Z' }], next_cursor: '' } });
    return route.fulfill({ json: { items: [], next_cursor: '' } });
  });
  return state;
}

test('the group list searches the current scope by displayed group number', async ({ page }, info) => {
  const all = catalogue(info);
  const state = await server(page);
  await page.goto(`${base}/qq/groups?lang=${info.project.metadata.locale}`);
  const group = page.getByRole('link', { name: config.name, exact: true });
  await expect(group).toBeVisible();
  const query = page.getByLabel(all.groups.searchGroups);
  await query.fill('0000');
  await query.press('Enter');
  await expect(page.getByText(all.common.empty, { exact: true })).toBeVisible();
  await query.fill('4821');
  await query.press('Enter');
  await expect(group).toBeVisible();
  expect(state.groupQueries).toEqual(['', '0000', '4821']);
});

test('a member is muted from the group page with the duration in seconds', async ({ page }, info) => {
  const all = catalogue(info); const g = all.groups;
  const state = await server(page);
  await page.goto(`${base}/qq/groups?lang=${info.project.metadata.locale}`);
  await page.getByRole('link', { name: config.name, exact: true }).click();
  await expect(page.getByText(g.memberStates.grace, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: g.manage, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(g.command, { exact: true }).selectOption('mute');
  await dialog.getByLabel(g.minutes).fill('30');
  await dialog.getByRole('button', { name: g.send, exact: true }).click();
  await expect(dialog.getByText(fill(g.commandSent, { state: g.states.unknown }), { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ method: 'POST', path: '/g1/commands', key: expect.any(String), body: { kind: 'mute', target: 'user-7', seconds: 1800 } }]);
});

test('a warning uses the selected member without a reason', async ({ page }, info) => {
  const all = catalogue(info); const g = all.groups;
  const state = await server(page);
  await page.goto(`${base}/qq/groups/g1?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: g.manage, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(g.command, { exact: true }).selectOption('warn');
  const send = dialog.getByRole('button', { name: g.send, exact: true });
  await expect(dialog.getByText(member.display_label, { exact: true })).toBeVisible();
  await expect(dialog.getByText(member.owner, { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel(g.reason)).toHaveCount(0);
  await expect(send).toBeEnabled();
  await send.click();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].body).toEqual({ kind: 'warn', target: 'user-7' });
});

test('bot actions awaiting confirmation are labelled and explained', async ({ page }, info) => {
  const g = catalogue(info).groups;
  await server(page);
  await page.goto(`${base}/qq/groups/g1?lang=${info.project.metadata.locale}`);
  // Narrow tab bars measure their overflow after the first render; click again until the tab is selected.
  const tab = page.getByRole('tab', { name: g.tabs.actions, exact: true });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1000 });
  }).toPass();
  await expect(page.getByText(g.unknownHint, { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: g.states.unknown, exact: true })).toBeVisible();
});

test('group settings save hours as seconds with the starting revision, and a conflict offers a reload', async ({ page }, info) => {
  const all = catalogue(info); const g = all.groups;
  const state = await server(page);
  await page.goto(`${base}/qq/groups/g1?lang=${info.project.metadata.locale}`);
  await page.getByRole('link', { name: g.tabs.config }).click();
  await page.getByLabel(g.config.graceHours).fill('48');
  await page.getByRole('checkbox', { name: g.config.requireQqConnect, exact: true }).check();
  await page.getByRole('button', { name: all.common.save, exact: true }).click();
  await expect(page.getByText(g.config.saved, { exact: true })).toBeVisible();
  const { id, school, number, password_set: _set, grace_policy_managed: _managed, revision, ...rest } = config;
  expect(state.writes[0]).toEqual({ method: 'PUT', path: '/g1', key: expect.any(String), body: { ...rest, id, school, grace_seconds: 48 * 3600, expected_revision: revision, require_qq_connect: true } });
});

test('a concurrent change to group settings keeps the draft', async ({ page }, info) => {
  const all = catalogue(info); const g = all.groups;
  await server(page, { conflict: true });
  await page.goto(`${base}/qq/groups/g1?lang=${info.project.metadata.locale}`);
  await page.getByRole('link', { name: g.tabs.config }).click();
  await page.getByLabel(g.config.welcome).fill('Hello again');
  await page.getByRole('button', { name: all.common.save, exact: true }).click();
  await page.getByRole('button', { name: all.common.reloadCompare, exact: true }).click();
  await expect(page.getByLabel(g.config.welcome)).toHaveValue('Hello again');
});

test('managed group governance starts from worker values and displays the applied revision', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const { groups, common } = catalogue(info);
  const labels = JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8')).groupsGovernance;
  await server(page);
  const local = { nickname_ads: false, message_ads: true, recall: false, clear_card: false };
  const writes = [];
  let desired = null;
  let state = 'local';
  let revoked = false;
  await page.route('**/api/v1/groups/g1/governance-policy', route => {
    if (revoked) return route.fulfill({ status: 403, json: { code: 'groups_forbidden' } });
    if (route.request().method() === 'GET') {
      return route.fulfill({
        json: { configurable: true, clear_card_available: false, desired,
          local: desired ? null : local, applied_revision: state === 'applied' ? desired.revision : null, state },
      });
    }
    const { expected_revision, ...flags } = route.request().postDataJSON();
    writes.push({ body: { expected_revision, ...flags }, key: route.request().headers()['idempotency-key'] });
    if (writes.length === 1) {
      desired = { ...flags, revision: expected_revision + 1 };
      state = 'pending';
      return route.abort('failed');
    }
    return route.fulfill({ json: desired });
  });
  await page.goto(`${base}/qq/groups/g1?lang=${locale}`);
  await page.getByRole('link', { name: groups.tabs.config }).click();
  const card = page.getByTestId('group-governance-policy');
  await expect(card.getByRole('switch', { name: labels.nickname_ads, exact: true })).not.toBeChecked();
  await expect(card.getByRole('switch', { name: labels.message_ads, exact: true })).toBeChecked();
  await expect(card.getByRole('switch', { name: labels.clear_card, exact: true })).toHaveCount(0);
  const recall = card.getByRole('switch', { name: labels.recall, exact: true });
  await recall.click();
  await card.getByRole('button', { name: common.save, exact: true }).click();
  await card.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(card.getByText(labels.states.pending, { exact: true })).toBeVisible();
  expect(writes[0]).toEqual({ body: { ...local, expected_revision: 0, recall: true }, key: expect.any(String) });
  expect(writes[1]).toEqual(writes[0]);
  state = 'applied';
  await card.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(card.getByText(labels.states.applied, { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const screenshots = process.env.STUHELPER_GROUP_GOVERNANCE_SCREENSHOTS;
  if (screenshots) {
    await card.screenshot({ path: `${screenshots}/governance-${info.project.name}.png`, animations: 'disabled' });
  }
  revoked = true;
  await recall.click();
  await card.getByRole('button', { name: common.save, exact: true }).click();
  await expect(card).toHaveCount(0);
});
