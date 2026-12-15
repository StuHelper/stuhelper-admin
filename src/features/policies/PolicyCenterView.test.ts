import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { fillNumber, mountForm } from '../../../tests/support/form-page';
import messages from '#/locales/zh-CN.json';
import PolicyCenterView from './PolicyCenterView.vue';

const confirm = vi.hoisted(() => vi.fn<(question: string) => Promise<boolean>>());
vi.mock('#/shared/composables/confirm', () => ({ useConfirm: () => confirm }));

const schema = [
  ['count', 'int', 2, 10],
  ['duration', 'duration_seconds', 60, 120],
  ['size', 'bytes', 1024, 2048],
  ['list', 'int_array', [1, 2], 10],
].map(([key, value_type, value, max]) => ({
  key: 'test.' + key, value_type, module: 'test', title_key: 'name', description_key: 'description',
  scope: 'school_overridable', default: value, min: 0, max,
}));
let dispose: () => void;
afterEach(() => { dispose?.(); vi.restoreAllMocks(); });

async function start(url = '/?school=school') {
  const writes: unknown[] = [];
  const view = await mountForm(PolicyCenterView, async (path, options) => {
    if (options?.method === 'PUT') {
      writes.push(JSON.parse(String(options.body)));
      return Response.json({ code: 'unknown_setting_code', detail: 'untrusted' }, { status: 400 });
    }
    if (String(path).includes('lifecycle-policy')) return Response.json({
      revision: 1, upload_ttl_seconds: 60, unreferenced_ttl_seconds: 600, pending_approval_ttl_seconds: 7200,
    });
    return Response.json(String(path).includes('/schema') ? schema : []);
  }, {}, url);
  dispose = view.dispose;
  return { ...view, writes };
}

it('keeps empty and fractional policy drafts invalid through blur and saves exact unit conversions', async () => {
  const { root, writes } = await start();
  for (const [key, invalid, valid] of [['count', '0.1', '0'], ['duration', '0.001', '1.5'], ['size', '0.1', '1.5']] as const) {
    const selector = 'input[aria-label="test.' + key + '"]';
    await vi.waitFor(() => expect(root.querySelector(selector)).toBeTruthy());
    const input = root.querySelector<HTMLInputElement>(selector)!;
    const save = root.querySelector<HTMLButtonElement>('[data-testid="policy-save-test.' + key + '"]')!;
    for (const value of ['', '-1', invalid, '11']) {
      await fillNumber(input, value);
      expect(save.disabled).toBe(true);
      expect(input.getAttribute('aria-invalid')).toBe('true');
    }
    await fillNumber(input, valid);
    expect(save.disabled).toBe(false);
  }
  root.querySelector<HTMLButtonElement>('[data-testid="policy-save-test.duration"]')!.click();
  await vi.waitFor(() => expect(document.querySelector('#policy-save-reason')).toBeTruthy());
  const reason = document.querySelector<HTMLInputElement>('#policy-save-reason')!;
  expect(document.querySelector('[data-testid="policy-diff-modal"]')?.textContent).toContain('90');
  reason.value = 'test change';
  reason.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  document.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')!.click();
  await vi.waitFor(() => expect(writes).toEqual([{ value: 90, expected_revision: 0, reason: 'test change' }]));
  await vi.waitFor(() => expect(document.querySelector('[data-testid="policy-error-alert"]')?.textContent).toContain(messages.policyCenter.errors.invalidInput));
});

it('guards lifecycle edits on scope change and leaving the policy center', async () => {
  const { root, router } = await start('/?school=school&tab=media-lifecycle');
  const field = '#media-lifecycle-upload_ttl_seconds';
  await vi.waitFor(() => expect(root.querySelector(field)).toBeTruthy());
  await fillNumber(root.querySelector<HTMLInputElement>(field)!, '90');
  confirm.mockReset().mockResolvedValue(false);
  root.querySelector<HTMLButtonElement>('header button')!.click();
  await nextTick();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(root.querySelector<HTMLInputElement>(field)?.value).toBe('90');
  await router.push('/away');
  expect(router.currentRoute.value.path).toBe('/');
  confirm.mockResolvedValue(true);
  root.querySelector<HTMLButtonElement>('header button')!.click();
  await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>(field)?.value).toBe('60'));
});

it('protects lifecycle drafts when the header changes the school query', async () => {
  const { root, router } = await start('/?school=school&tab=media-lifecycle');
  const field = '#media-lifecycle-upload_ttl_seconds';
  await vi.waitFor(() => expect(root.querySelector(field)).toBeTruthy());
  await fillNumber(root.querySelector<HTMLInputElement>(field)!, '90');
  confirm.mockReset().mockResolvedValue(false);
  await router.replace({ query: { ...router.currentRoute.value.query, q: 'filter' } });
  expect(confirm).not.toHaveBeenCalled();
  const query = { ...router.currentRoute.value.query, school: 'other' };
  await router.replace({ query });
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(router.currentRoute.value.query.school).toBe('school');
  expect(root.querySelector<HTMLInputElement>(field)?.value).toBe('90');
  confirm.mockResolvedValue(true);
  await router.replace({ query });
  expect(router.currentRoute.value.query.school).toBe('other');
  await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>(field)?.value).toBe('60'));
});

it('checks every array element and keeps invalid tokens when cancelling a scope switch', async () => {
  const { root } = await start();
  await vi.waitFor(() => expect(root.querySelector('input[aria-label="test.list"]')).toBeTruthy());
  const list = root.querySelector<HTMLInputElement>('input[aria-label="test.list"]')!;
  const save = root.querySelector<HTMLButtonElement>('[data-testid="policy-save-test.list"]')!;
  for (const invalid of ['1,,2', '1, 2.5', '1, -1', '2, 11', '1, 9007199254740992']) {
    await fillNumber(list, invalid);
    expect(save.disabled).toBe(true);
    expect(list.getAttribute('aria-invalid')).toBe('true');
  }
  confirm.mockReset().mockResolvedValue(false);
  root.querySelector<HTMLButtonElement>('header button')!.click();
  await nextTick();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(list.value).toBe('1, 9007199254740992');
  await fillNumber(list, '0, 10');
  expect(save.disabled).toBe(false);
  confirm.mockResolvedValue(true);
  root.querySelector<HTMLButtonElement>('header button')!.click();
  await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>('input[aria-label="test.list"]')?.value).toBe('1, 2'));
});

it('clears lifecycle drafts on denied writes and translates the failure', async () => {
  const writes: unknown[] = [];
  const view = await mountForm(PolicyCenterView, async (path, options) => {
    if (options?.method === 'PUT') {
      writes.push(JSON.parse(String(options.body)));
      return Response.json({ code: 'forbidden' }, { status: 403 });
    }
    if (String(path).includes('lifecycle-policy')) return Response.json({
      revision: 1, upload_ttl_seconds: 60, unreferenced_ttl_seconds: 600, pending_approval_ttl_seconds: 7200,
    });
    return Response.json([]);
  }, {}, '/?tab=media-lifecycle');
  dispose = view.dispose;
  const selector = '#media-lifecycle-upload_ttl_seconds';
  await vi.waitFor(() => expect(view.root.querySelector(selector)).toBeTruthy());
  const input = view.root.querySelector<HTMLInputElement>(selector)!;
  await fillNumber(input, '90');
  input.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  await vi.waitFor(() => expect(view.root.querySelector(selector)).toBeNull());
  expect(writes).toEqual([{ revision: 1, upload_ttl_seconds: 90, unreferenced_ttl_seconds: 600, pending_approval_ttl_seconds: 7200 }]);
  expect(view.root.textContent).toContain(messages.page.errors.forbidden);
  expect(view.root.textContent).not.toContain('forbidden');
});

it('localizes revision history failures and does not offer rollback on a denied read', async () => {
  const view = await mountForm(PolicyCenterView, async path => {
    if (String(path).includes('/revisions')) return Response.json({ code: 'forbidden' }, { status: 403 });
    return Response.json(String(path).includes('/schema') ? schema : []);
  });
  dispose = view.dispose;
  const selector = '[data-testid="policy-history-test.count"]';
  await vi.waitFor(() => expect(view.root.querySelector(selector)).toBeTruthy());
  view.root.querySelector<HTMLButtonElement>(selector)!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-testid="policy-history-drawer"]')?.textContent).toContain(messages.page.errors.forbidden));
  expect(document.querySelector('[data-testid^="policy-rollback-"]')).toBeNull();
});

it('describes the school-specific Boya preselection window in the policy center', () => {
  const entry = messages.policyCenter.descriptors.policy.community.boya_preview_days;
  expect(entry.title).toBeTruthy();
  expect(entry.description).toBeTruthy();
});
