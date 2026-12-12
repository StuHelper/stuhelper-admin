import fs from 'node:fs';

import { selectBillingUser, stubBillingUserSearch } from '../billing-user-fixture.mjs';
import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const cny = (info, minor) => new Intl.NumberFormat(info.project.metadata.locale, { style: 'currency', currency: 'CNY', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);
const base = 'http://127.0.0.1:18786';
const points = (all, info, count) => all.billing.pointsAmount.replace('{amount}', new Intl.NumberFormat(info.project.metadata.locale).format(count));
const target = { issuer: 'https://id.example.invalid', subject: 'user-1' };
const order = (values) => ({ points: 0, reference: 'topup-1', channel: 'demo-pay', reason: 'Charged by mistake.', created_at: '2026-11-01T00:00:00Z', allocations: [], original_points: 0, original_amount_minor: 0, receipt_reference: '', failure_code: '', ...values });
const reward = (event_id, occurred_at) => ({ event_id, rule_id: 'review-published', version: 2, points: 5, state: 'granted', occurred_at, lot_id: 'lot', revoked: false });
const rule = { id: 'review-published', version: 2, effective_at: '2026-10-01T00:00:00Z', enabled: true, points: 5, valid_seconds: 0, period_seconds: 86_400, limit: 3, object_scoped: true, object_type: 'review' };
const legacyRule = { id: 'legacy-object-rule', version: 1, effective_at: rule.effective_at, enabled: true, points: 8, valid_seconds: 0, period_seconds: 86_400, limit: 3, object_scoped: true };
const resourceRule = { ...rule, id: 'resource-published', points: 11, object_type: 'resource' };

// Billing server following the billing contract. Writes are recorded with their idempotency keys.
async function server(page, { loseFirstOfferSave = false } = {}) {
  await schoolSession(page);
  await stubBillingUserSearch(page, target);
  const state = { refunds: [order({ id: 'r1', kind: 'refund', state: 'submitted', amount_minor: 3000, target }), order({ id: 'r2', kind: 'refund', state: 'awaiting_manual', amount_minor: 1000, receipt_reference: 'rcpt-9', target }), order({ id: 'r3', kind: 'refund', state: 'needs_review', amount_minor: 500, target })], rewards: [reward('review-corrected', '2026-11-01T00:00:00Z'), reward('abuse', '2026-11-02T00:00:00Z')], rules: [rule, legacyRule, resourceRule], offers: [{ id: 'points-120', enabled: true, amount_minor: 1000, points: 120, valid_seconds: 30 * 86_400, version: 3 }], writes: [], reads: [] };
  await page.route('**/api/v1/billing/admin/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1/billing/admin', '');
    if (request.method() === 'GET') {
      state.reads.push(`${path}${url.search}`);
      if (path === '/refunds') return route.fulfill({ json: { items: state.refunds.filter((item) => item.state === url.searchParams.get('state')), next: '' } });
      if (path === '/channels') return route.fulfill({ json: { items: [{ id: 'demo-pay', enabled: false, amounts_minor: [1000, 3000], original_refunds: true }], next: '' } });
      if (path === '/offers') return route.fulfill({ json: { items: state.offers, next: '' } });
      if (path === '/rules') return route.fulfill({ json: { items: state.rules, next: '' } });
      if (path === '/reward-objects') {
        const selected = state.rules.find(item => item.id === url.searchParams.get('rule_id'));
        if (!selected?.object_type) return route.fulfill({ status: 409, json: { code: 'billing_conflict', reason: 'invalid_state' } });
        const q = url.searchParams.get('q');
        const candidate = selected.object_type === 'review'
          ? { id: 'ReviewCode42', title: 'Calculus discussion' }
          : { id: 'resource-42', title: 'Calculus resource' };
        const items = q === 'Calculus' ? [candidate] : [];
        return route.fulfill({ json: { object_type: selected.object_type, items, next: '' } });
      }
      if (path === '/accounts') return route.fulfill({ json: { target, rewards: { items: state.rewards, next: '' }, wallet: { points: 40, permanent_points: 40, expiring_points: 0, expiring_soon_points: 0, ivory_minor: 2500, frozen_ivory_minor: 0, debt_points: 0, frozen: false }, orders: { items: [order({ id: 'p1', kind: 'purchase', state: 'succeeded', amount_minor: 1000, points: 120, reference: 'points-120' })], next: '' }, ledger: { items: [{ id: 'e1', asset: 'points', kind: 'reward', amount: 5, reference: 'ev', created_at: '2026-11-02T00:00:00Z' }], next: '' } } });
      return route.fulfill({ status: 404, json: { code: 'billing_not_found' } });
    }
    const body = request.postDataJSON();
    state.writes.push({ path, body, key: request.headers()['idempotency-key'] });
    if (path === '/purchase-refunds') return route.fulfill({ json: order({ id: 'p1-refund', kind: 'purchase_refund', state: 'succeeded', amount_minor: 1000 }) });
    if (path === '/refunds/r1/review') return route.fulfill({ json: order({ id: 'r1', kind: 'refund', state: 'processing', amount_minor: 3000 }) });
    if (path === '/orders/r3/payment-review') return route.fulfill({ json: order({ id: 'r3', kind: 'refund', state: 'review_query_pending', amount_minor: 500 }) });
    if (path === '/refunds/r2/manual-result') return route.fulfill({ json: order({ id: 'r2', kind: 'refund', state: body.succeeded ? 'succeeded' : 'failed', amount_minor: 1000 }) });
    const config = /^\/(offers|rules)\/([^/]+)$/u.exec(path);
    if (config) {
      const list = config[1] === 'offers' ? state.offers : state.rules;
      const current = list.find(item => item.id === config[2]);
      if (body.version !== (current?.version ?? 0)) {
        if (loseFirstOfferSave && current && state.writes.length === 2 && state.writes[0].key === state.writes[1].key) {
          return route.fulfill({ json: current });
        }
        return route.fulfill({ status: 409, json: { code: 'billing_closure_conflict' } });
      }
      const saved = { ...body, ...(config[1] === 'rules' ? { effective_at: rule.effective_at } : {}), version: body.version + 1 };
      if (current) list.splice(list.indexOf(current), 1, saved);
      else list.push(saved);
      if (loseFirstOfferSave && config[1] === 'offers' && state.writes.length === 1) return route.abort('failed');
      return route.fulfill({ json: saved });
    }
    if (path === '/revocations') {
      const item = state.rewards.find(reward => reward.event_id === body.event_id);
      item.revoked = true;
      return route.fulfill({ json: item });
    }
    if (path === '/rewards') return route.fulfill({ json: { event_id: body.event.event_id, rule_id: body.event.rule_id, version: 2, points: 5, state: 'granted', occurred_at: body.event.occurred_at, lot_id: 'lot', revoked: false } });
    return route.fulfill({ status: 404, json: { code: 'billing_not_found' } });
  });
  return state;
}

async function chooseRefundState(page, label) {
  const segmented = page.locator('.ant-segmented');
  const select = page.locator('main .ant-select-selector').first();
  await expect(segmented.or(select)).toBeVisible();
  if (await segmented.count()) {
    await segmented.getByText(label, { exact: true }).click();
    return;
  }
  await select.click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByTitle(label, { exact: true })
    .click();
}

test('a submitted refund is approved for manual payout and the payout result is recorded', async ({ page }, info) => {
  const all = catalogue(info); const b = all.billing; const state = await server(page);
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('cell', { name: cny(info, 3000), exact: true })).toBeVisible();
  await page.getByRole('button', { name: b.refunds.handle, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await drawer.getByRole('radio', { name: b.refunds.reject, exact: true }).check();
  const confirmReject = drawer.getByRole('button', { name: b.refunds.confirmReject, exact: true });
  await expect(confirmReject).toBeEnabled();
  await drawer.getByRole('radio', { name: b.refunds.approve, exact: true }).check();
  await drawer.getByRole('checkbox', { name: b.refunds.manual, exact: true }).check();
  const approve = drawer.getByRole('button', { name: b.refunds.confirmApprove, exact: true });
  await expect(drawer.locator('#refund-review-reason')).toHaveCount(0);
  await expect(drawer.getByText(target.subject, { exact: true })).toHaveCount(0);
  await approve.click();
  await expect(drawer.getByText(b.refunds.done.approved, { exact: true })).toBeVisible();
  expect(state.writes[0]).toEqual({ path: '/refunds/r1/review', key: expect.any(String), body: { target, approve: true, manual: true } });
  await drawer.locator('.ant-drawer-close').click();
  await expect(page.getByText(b.refunds.empty, { exact: true })).toBeVisible();

  await chooseRefundState(page, b.orderState.awaiting_manual);
  await page.getByRole('button', { name: b.refunds.handle, exact: true }).click();
  await expect(drawer.getByText('rcpt-9', { exact: true })).toBeVisible();
  const record = drawer.getByRole('button', { name: b.refunds.record, exact: true });
  await expect(record).toBeDisabled();
  await drawer.getByLabel(b.refunds.paymentReference).fill('bank-777');
  await expect(record).toBeDisabled();
  await drawer.getByLabel(b.refunds.paymentChannel).fill('bank-a-corporate');
  await expect(drawer.locator('#refund-manual-reason')).toHaveCount(0);
  await record.click();
  await expect(drawer.getByText(b.refunds.done.paid, { exact: true })).toBeVisible();
  expect(state.writes[1]).toEqual({ path: '/refunds/r2/manual-result', key: expect.any(String), body: { target, succeeded: true, payment_channel: 'bank-a-corporate', payment_reference: 'bank-777' } });
});

test('a failed manual payout can be recorded without a payment reference', async ({ page }, info) => {
  const { billing: b } = catalogue(info);
  const state = await server(page);
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}`);
  await chooseRefundState(page, b.orderState.awaiting_manual);
  await page.getByRole('button', { name: b.refunds.handle, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  const record = drawer.getByRole('button', { name: b.refunds.record, exact: true });
  await drawer.getByRole('radio', { name: b.refunds.notPaid, exact: true }).check();
  const channel = drawer.getByLabel(b.refunds.paymentChannel);
  await channel.fill('banK-a-corporate');
  await expect(record).toBeDisabled();
  await channel.fill('bank-a-corporate');
  await expect(drawer.getByLabel(b.refunds.paymentReference)).toHaveValue('');
  await record.click();
  await expect(drawer.getByText(b.refunds.done.payoutFailed, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{
    path: '/refunds/r2/manual-result',
    key: expect.any(String),
    body: { target, succeeded: false, payment_channel: 'bank-a-corporate', payment_reference: '' },
  }]);
});

test('an offer is saved with the version that was read and disabled channels are listed', async ({ page }, info) => {
  const all = catalogue(info); const c = all.billing.config; const state = await server(page);
  await page.goto(`${base}/billing/config?lang=${info.project.metadata.locale}`);
  await expect(page.getByText(c.disabled, { exact: true })).toBeVisible();
  await page.getByRole('row').filter({ hasText: points(all, info, 120) }).getByRole('button', { name: all.common.edit, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.locator('#billing-config-id')).toHaveCount(0);
  await drawer.getByLabel(c.price).fill('12.5');
  await drawer.getByRole('button', { name: all.common.save, exact: true }).click();
  await expect(drawer.getByText(all.common.saved, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: '/offers/points-120', key: expect.any(String), body: { id: 'points-120', enabled: true, amount_minor: 1250, points: 120, valid_seconds: 30 * 86_400, version: 3 } }]);
});

test('new point offers and reward rules get hidden stable IDs', async ({ page }, info) => {
  const all = catalogue(info); const c = all.billing.config;
  const state = await server(page, { loseFirstOfferSave: true });
  await page.goto(`${base}/billing/config?lang=${info.project.metadata.locale}`);
  const drawer = page.locator('.ant-drawer-content:visible');
  const save = () => drawer.getByRole('button', { name: all.common.save, exact: true }).click();
  await page.getByRole('button', { name: c.newOffer, exact: true }).click();
  await expect(drawer.locator('#billing-config-id')).toHaveCount(0);
  await drawer.locator('#billing-config-price').fill('12.50');
  await drawer.locator('#billing-config-points').fill('321');
  await save();
  await drawer.getByRole('button', { name: all.common.retryOriginal, exact: true }).click();
  await expect(drawer.getByText(all.common.saved, { exact: true })).toBeVisible();
  const original = state.writes[0];
  const offerId = original.body.id;
  expect(offerId).toMatch(/^offer-[0-9a-f-]{36}$/u);
  expect(original).toMatchObject({ path: '/offers/' + offerId, body: { amount_minor: 1250, points: 321, version: 0 } });
  expect(state.writes[1]).toEqual(original);
  await drawer.locator('.ant-drawer-close').click();
  await page.reload();
  const offerRow = page.getByRole('row').filter({ hasText: points(all, info, 321) });
  await expect(offerRow).not.toContainText(offerId);
  await offerRow.getByRole('button', { name: all.common.edit, exact: true }).click();
  await drawer.locator('#billing-config-points').fill('322');
  await save();
  await expect(drawer.getByText(all.common.saved, { exact: true })).toBeVisible();
  expect(state.writes[2]).toMatchObject({ path: '/offers/' + offerId, body: { id: offerId, points: 322, version: 1 } });

  await drawer.locator('.ant-drawer-close').click();
  await page.getByRole('button', { name: c.newRule, exact: true }).click();
  await expect(drawer.locator('#billing-config-id')).toHaveCount(0);
  await drawer.locator('#billing-config-points').fill('432');
  await save();
  await expect(drawer.getByText(all.common.saved, { exact: true })).toBeVisible();
  const ruleId = state.writes[3].body.id;
  expect(ruleId).toMatch(/^rule-[0-9a-f-]{36}$/u);
  expect(state.writes[3]).toMatchObject({ path: '/rules/' + ruleId, body: { points: 432, version: 0 } });
  await drawer.locator('.ant-drawer-close').click();
  const ruleRow = page.getByRole('row').filter({ hasText: points(all, info, 432) });
  await expect(ruleRow).not.toContainText(ruleId);
  await ruleRow.getByRole('button', { name: all.common.edit, exact: true }).click();
  await drawer.locator('#billing-config-points').fill('433');
  await save();
  await expect(drawer.getByText(all.common.saved, { exact: true })).toBeVisible();
  expect(state.writes[4]).toMatchObject({ path: '/rules/' + ruleId, body: { id: ruleId, points: 433, version: 1 } });
});

test('an account lookup shows the wallet and a reward is granted once per event', async ({ page }, info) => {
  const all = catalogue(info); const a = all.billing.accounts; const state = await server(page);
  await page.goto(`${base}/billing/accounts?lang=${info.project.metadata.locale}`);
  await selectBillingUser(page, all);
  await expect(page.getByText(a.wallet, { exact: true })).toBeVisible();
  expect(state.reads).toContain(`/accounts?issuer=${encodeURIComponent(target.issuer)}&subject=user-1&orders_limit=50&ledger_limit=50`);
  await expect(page.getByRole('button', { name: a.refundPurchase, exact: true })).toBeVisible();
  await page.getByRole('tab', { name: a.grant, exact: true }).click();
  const ruleControl = page.locator('.ant-form-item').filter({ hasText: a.rule }).locator('.ant-select-selector');
  await ruleControl.click();
  const rewardChoice = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first();
  await expect(rewardChoice).toContainText(points(all, info, 5));
  await expect(rewardChoice).not.toContainText(rule.id);
  const legacyChoice = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').filter({ hasText: points(all, info, 8) });
  await expect(legacyChoice).toHaveClass(/ant-select-item-option-disabled/);
  await rewardChoice.click();
  const grant = page.getByRole('button', { name: a.grantSubmit, exact: true });
  // The rule counts per item, so the item is required.
  await expect(grant).toBeDisabled();
  const object = page.getByRole('combobox', { name: a.object });
  await object.fill('Calculus');
  const option = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle('Calculus discussion', { exact: true });
  await expect(option).toBeVisible();
  await expect(grant).toBeDisabled();
  if (['desktop-zh-CN', 'mobile-ar-EG'].includes(info.project.name)) await page.screenshot({ path: info.outputPath('reward-object-select.png'), animations: 'disabled' });
  await option.click();
  await expect(grant).toBeEnabled();
  await ruleControl.click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').filter({ hasText: points(all, info, 11) }).click();
  await expect(grant).toBeDisabled();
  await ruleControl.click();
  await rewardChoice.click();
  await expect(grant).toBeDisabled();
  await object.fill('Calculus');
  await option.click();
  await grant.click();
  await expect(page.getByText(a.rewardState.granted, { exact: true })).toBeVisible();
  expect(state.reads).toContain('/reward-objects?rule_id=review-published&q=Calculus&limit=50');
  expect(state.writes).toEqual([{ path: '/rewards', key: expect.any(String), body: { target, event: { event_id: expect.stringMatching(/^[0-9a-f-]{36}$/), rule_id: 'review-published', object_type: 'review', object_id: 'ReviewCode42', occurred_at: expect.any(String) } } }]);
});

test('reward rule settings choose a typed scope and lock legacy mapping', async ({ page }, info) => {
  const all = catalogue(info);
  const labels = JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).billingReward;
  const state = await server(page);
  await page.goto(`${base}/billing/config?lang=${info.project.metadata.locale}`);
  const drawer = page.locator('.ant-drawer-content');
  const oldRule = page.getByRole('row').filter({ hasText: points(all, info, 8) });
  await oldRule.getByRole('button', { name: all.common.edit, exact: true }).click();
  await expect(drawer.getByRole('combobox', { name: labels.scope, exact: true })).toBeDisabled();
  await expect(drawer.getByText(labels.legacyNotice, { exact: true })).toBeVisible();
  await drawer.locator('.ant-drawer-close').click();
  await page.getByRole('button', { name: all.billing.config.newRule, exact: true }).click();
  await drawer.locator('#billing-config-points').fill('17');
  await drawer.locator('.ant-form-item').filter({ hasText: labels.scope }).locator('.ant-select-selector').click();
  const popup = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  for (const type of ['resource', 'review', 'course']) {
    await expect(popup.getByTitle(labels[type], { exact: true })).toBeVisible();
  }
  if (['desktop-zh-CN', 'mobile-ar-EG'].includes(info.project.name)) await page.screenshot({ path: info.outputPath('reward-rule-scope.png'), animations: 'disabled' });
  await popup.getByTitle(labels.course, { exact: true }).click();
  await drawer.getByRole('button', { name: all.common.save, exact: true }).click();
  await expect(drawer.getByText(all.common.saved, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: '/rules/' + state.writes[0].body.id, key: expect.any(String), body: expect.objectContaining({ points: 17, object_scoped: true, object_type: 'course' }) }]);
  expect(state.writes[0].body).not.toHaveProperty('effective_at');
});

test('points-purchase refunds require an explicit eligible category', async ({ page }, info) => {
  const labels = catalogue(info); const accounts = labels.billing.accounts; const state = await server(page);
  await page.goto(`${base}/billing/accounts?lang=${info.project.metadata.locale}`);
  await selectBillingUser(page, labels);
  await page.getByRole('button', { name: accounts.refundPurchase, exact: true }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: accounts.confirmRefund, exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('radio', { name: accounts.refundReason.under_delivery, exact: true }).check();
  await confirm.click();
  await expect(page.getByText(accounts.refunded, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: '/purchase-refunds', key: expect.any(String), body: { target, purchase_id: 'p1', category: 'under_delivery' } }]);
});

test('restoring reward quota requires an explicit selection for each revocation', async ({ page }, info) => {
  const all = catalogue(info); const a = all.billing.accounts; const state = await server(page);
  await page.goto(`${base}/billing/accounts?lang=${info.project.metadata.locale}`);
  await selectBillingUser(page, all);
  const tab = page.getByRole('tab', { name: a.revoke, exact: true });
  await tab.focus();
  await tab.press('Enter');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const restore = page.getByRole('checkbox', { name: a.restoreQuota });
  for (const restoreQuota of [true, false]) {
    const event = restoreQuota ? 'review-corrected' : 'abuse';
    await expect(restore).not.toBeChecked();
    await page.locator('#billing-revoke-event').press('ArrowDown');
    await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first().click();
    await expect(page.locator('#billing-revoke-reason')).toHaveCount(0);
    if (restoreQuota) await restore.check();
    await page.getByRole('button', { name: a.revokeSubmit, exact: true }).click();
    await expect(page.getByText(a.revoked, { exact: true })).toBeVisible();
    expect(state.writes.at(-1)).toEqual({ path: '/revocations', key: expect.any(String), body: { target, event_id: event, restore_quota: restoreQuota } });
  }
});

test('a refund whose automatic queries ran out gets one more query without a manual reason', async ({ page }, info) => {
  const all = catalogue(info); const b = all.billing; const state = await server(page);
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}`);
  await chooseRefundState(page, b.orderState.needs_review);
  await page.getByRole('button', { name: b.refunds.handle, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  const submit = drawer.getByRole('button', { name: b.review.submit, exact: true });
  await expect(drawer.getByLabel(b.review.evidence)).toHaveCount(0);
  await expect(drawer.locator('#billing-review-reason')).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(drawer.getByText(b.refunds.done.review.retry_query, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: '/orders/r3/payment-review', key: expect.any(String), body: { target, action: 'retry_query' } }]);
});

async function latePaymentServer(page, { denied = false } = {}) {
  const pending = new Map();
  for (const values of [
    { id: 'late-topup', kind: 'topup', state: 'expired', amount_minor: 2450, providerReference: '' },
    { id: 'late-refund', kind: 'refund', state: 'failed', amount_minor: 1800, providerReference: 'channel-refund-23' },
  ]) {
    const { providerReference, ...orderFields } = values;
    pending.set(values.id, order({ ...orderFields, target, late_payment: {
      state: 'needs_review', original_state: values.state, amount_minor: values.amount_minor,
      provider_reference: providerReference, created_at: '2026-11-03T00:00:00Z',
    } }));
  }
  const receipts = new Map();
  const state = { writes: [], reads: [], pending };
  await page.route('**/api/v1/billing/admin/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1/billing/admin', '');
    if (request.method() === 'GET') {
      state.reads.push(`${path}${url.search}`);
      if (path === '/refunds') return route.fulfill({ json: { items: [], next: '' } });
      if (path === '/orders' && url.searchParams.get('state') === 'late_payment') {
        return route.fulfill({ json: { items: [...pending.values()], next: '' } });
      }
      return route.fulfill({ status: 404, json: { code: 'billing_not_found' } });
    }

    const id = /^\/orders\/([^/]+)\/payment-review$/.exec(path)?.[1];
    const key = request.headers()['idempotency-key'];
    const body = request.postDataJSON();
    state.writes.push({ path, body, key });
    if (denied) return route.fulfill({ status: 403, json: { code: 'billing_forbidden' } });
    if (receipts.has(key)) return route.fulfill({ json: receipts.get(key) });
    const item = pending.get(id);
    if (!item) return route.fulfill({ status: 409, json: { code: 'billing_conflict', reason: 'invalid_state' } });
    if (item.kind === 'refund' && body.action === 'confirm_late_settled') {
      return route.fulfill({ status: 409, json: { code: 'billing_insufficient_funds', missing: 1800 } });
    }
    const result = order({ id, kind: item.kind, state: item.kind === 'topup' ? 'succeeded' : item.state, amount_minor: item.amount_minor });
    receipts.set(key, result);
    pending.delete(id);
    if (item.kind === 'topup') return route.abort('failed');
    return route.fulfill({ json: result });
  });
  return state;
}

test('late payment review records verified outcomes and retries only the original command', async ({ page }, info) => {
  const all = catalogue(info); const b = all.billing; const late = b.review.late;
  const state = await latePaymentServer(page);
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}`);
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  await chooseRefundState(page, late.queue);
  await expect(page.getByRole('cell', { name: cny(info, 2450), exact: true })).toBeVisible();
  expect(state.reads).toContain('/orders?state=late_payment&limit=50');
  const topup = page.getByRole('row').filter({ hasText: cny(info, 2450) });
  await topup.getByRole('button', { name: b.refunds.handle }).click();
  const drawer = page.locator('.ant-drawer-content').filter({ hasText: late.title });
  await expect(drawer.getByText(b.orderState.expired, { exact: true })).toBeVisible();
  await expect(drawer.getByText(b.kind.topup, { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: b.refunds.showPayee })).toHaveCount(0);
  await expect(drawer.getByRole('radio', { name: b.review.retry_query })).toHaveCount(0);
  const submit = drawer.getByRole('button', { name: late.submit });
  await expect(submit).toBeDisabled();
  await drawer.getByRole('radio', { name: late.confirm_late_settled }).check();
  await expect(submit).toBeDisabled();
  await drawer.getByLabel(b.review.evidence).fill('statement-17');
  await drawer.getByLabel(late.channelReference).fill('channel-topup-17');
  await submit.click();
  await expect(drawer.getByText(all.common.uncertain, { exact: true })).toBeVisible();
  const retryOriginal = drawer.getByRole('button', { name: all.common.retryOriginal });
  await retryOriginal.focus();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('radio', { name: late.confirm_late_returned })).toBeDisabled();
  await retryOriginal.click();
  await expect(drawer.getByText(late.settled, { exact: true })).toBeVisible();
  expect(state.writes[0]).toEqual({ path: '/orders/late-topup/payment-review', key: expect.any(String), body: {
    target, action: 'confirm_late_settled',
    evidence_reference: 'statement-17', provider_reference: 'channel-topup-17',
  } });
  expect(state.writes[1]).toEqual(state.writes[0]);
  await drawer.locator('.ant-drawer-close').click();
  await expect(topup).toHaveCount(0);

  await page.getByRole('row').filter({ hasText: cny(info, 1800) }).getByRole('button', { name: b.refunds.handle }).click();
  await expect(drawer.getByText('channel-refund-23', { exact: true })).toBeVisible();
  await expect(drawer.getByText(b.orderState.failed, { exact: true })).toBeVisible();
  await drawer.getByRole('radio', { name: late.confirm_late_settled }).check();
  await drawer.getByLabel(b.review.evidence).fill('statement-23');
  await submit.click();
  await expect(drawer.getByRole('alert')).toHaveText(all.errors.billing_insufficient_funds);
  await expect(drawer.getByLabel(b.review.evidence)).toHaveValue('statement-23');
  expect(state.pending.has('late-refund')).toBe(true);

  await drawer.getByRole('radio', { name: late.confirm_late_returned }).check();
  await submit.click();
  await expect(drawer.getByText(late.returned, { exact: true })).toBeVisible();
  expect(state.writes[3]).toEqual({ path: '/orders/late-refund/payment-review', key: expect.any(String), body: {
    target, action: 'confirm_late_returned', evidence_reference: 'statement-23',
  } });
  expect(state.writes[3].key).not.toBe(state.writes[2].key);
  await drawer.locator('.ant-drawer-close').click();
  await expect(page.getByText(late.empty, { exact: true })).toBeVisible();
});

test('a denied late payment command clears the open case and queue', async ({ page }, info) => {
  const all = catalogue(info); const b = all.billing; const late = b.review.late;
  const state = await latePaymentServer(page, { denied: true });
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}`);
  await chooseRefundState(page, late.queue);
  await page.getByRole('row').filter({ hasText: cny(info, 1800) }).getByRole('button', { name: b.refunds.handle }).click();
  const drawer = page.locator('.ant-drawer-content').filter({ hasText: late.title });
  await drawer.getByRole('radio', { name: late.confirm_late_returned }).check();
  await drawer.getByLabel(b.review.evidence).fill('statement-23');
  await drawer.getByRole('button', { name: late.submit }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByText(all.errors.billing_forbidden, { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: cny(info, 1800), exact: true })).toHaveCount(0);
  expect(state.writes).toHaveLength(1);
  expect(state.pending.size).toBe(2);
});

test('platform refunds enforce 403 clearing and preserve original idempotency key across header school switches', async ({ page }, info) => {
  const all = catalogue(info);
  const b = all.billing;
  await schoolSession(page, 'school-a');
  const firstOrder = order({ id: 'r-switch', kind: 'refund', state: 'submitted', amount_minor: 3300, target });

  let mode = 'page-403';
  let releasePending;
  const writeKeys = [];
  let failOnce = true;

  await page.route('**/api/v1/billing/admin/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1/billing/admin', '');
    if (request.method() === 'GET' && path === '/refunds') {
      if (url.searchParams.get('after') === 'c2') {
        await new Promise((resolve) => { releasePending = resolve; });
        return route.fulfill({ status: 403, json: { code: 'billing_forbidden' } });
      }
      return route.fulfill({ json: { items: [firstOrder], next: mode === 'page-403' ? 'c2' : '' } });
    }
    if (request.method() === 'POST' && path === '/refunds/r-switch/review') {
      writeKeys.push(request.headers()['idempotency-key']);
      if (mode === 'write-403') {
        await new Promise((resolve) => { releasePending = resolve; });
        return route.fulfill({ status: 403, json: { code: 'billing_forbidden' } });
      }
      if (failOnce) {
        failOnce = false;
        return route.abort('failed');
      }
      return route.fulfill({ json: order({ id: 'r-switch', kind: 'refund', state: 'processing', amount_minor: 3300 }) });
    }
    return route.fulfill({ status: 404, json: { code: 'billing_not_found' } });
  });

  async function switchHeaderSchool(nextSchool) {
    await page.evaluate((s) => {
      const next = new URL(window.location.href);
      next.searchParams.set('school', s);
      window.history.pushState({}, '', next.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, nextSchool);
  }

  // 1. Pagination 403 after header school switch MUST clear private refund rows.
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}&school=school-a`);
  await expect(page.getByRole('cell', { name: cny(info, 3300), exact: true })).toBeVisible();
  await page.getByRole('button', { name: all.common.loadMore, exact: true }).click();
  await expect.poll(() => typeof releasePending).toBe('function');
  await switchHeaderSchool('school-b');
  releasePending();
  releasePending = undefined;
  await expect(page.getByRole('cell', { name: cny(info, 3300), exact: true })).toHaveCount(0);
  await expect(page.getByText(all.errors.billing_forbidden, { exact: true })).toBeVisible();

  // 2. Approval write 403 after header school switch MUST close drawer & clear rows (never show retry).
  mode = 'write-403';
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}&school=school-b`);
  await page.getByRole('row').filter({ hasText: cny(info, 3300) }).getByRole('button', { name: b.refunds.handle }).click();
  const drawer = page.locator('.ant-drawer-content').filter({ hasText: b.refunds.drawer });
  await drawer.getByRole('button', { name: b.refunds.confirmApprove, exact: true }).click();
  await expect.poll(() => typeof releasePending).toBe('function');
  await switchHeaderSchool('school-c');
  releasePending();
  releasePending = undefined;
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('cell', { name: cny(info, 3300), exact: true })).toHaveCount(0);
  await expect(page.getByText(all.errors.billing_forbidden, { exact: true })).toBeVisible();

  // 3. Real network loss + header school switch preserves uncertain lock & replays with the SAME Idempotency-Key.
  mode = 'network-retry';
  writeKeys.length = 0;
  await page.goto(`${base}/billing/refunds?lang=${info.project.metadata.locale}&school=school-c`);
  await page.getByRole('row').filter({ hasText: cny(info, 3300) }).getByRole('button', { name: b.refunds.handle }).click();
  await drawer.getByRole('button', { name: b.refunds.confirmApprove, exact: true }).click();
  await expect(drawer.getByRole('button', { name: all.common.retryOriginal, exact: true })).toBeVisible();
  await switchHeaderSchool('school-a');
  await expect(drawer.getByRole('button', { name: b.refunds.confirmApprove, exact: true })).toBeDisabled();
  await drawer.getByRole('button', { name: all.common.retryOriginal, exact: true }).click();
  await expect(drawer.getByText(b.refunds.done.recorded, { exact: true })).toBeVisible();
  expect(writeKeys).toHaveLength(2);
  expect(writeKeys[0]).toBe(writeKeys[1]);
});
