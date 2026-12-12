// @vitest-environment happy-dom
import { createStandaloneApp } from '../../../tests/support/query-app';
import { h, nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { type CustodyBinding, CustodyError } from '@stuhelper/sdk/domains/storage';

import { useCustody } from './useCustody';

const item: CustodyBinding = {
  id: 'fixture-id', adapter: 'bhpan', revision: 1, state: 'blocked',
  authorization_expires_at: '2030-01-01T00:00:00Z', request_id: 'fixture-request',
  last_error: '',
};
const disposals: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
});
async function settle() {
  for (let n = 0; n < 10; n++) await Promise.resolve();
  await nextTick();
}
function fixture() {
  return {
    list: vi.fn().mockResolvedValue({ items: [item], next_cursor: '' }),
    resume: vi.fn().mockResolvedValue(item),
  };
}
function mount(api: ReturnType<typeof fixture>) {
  let model: ReturnType<typeof useCustody> | undefined;
  const app = createStandaloneApp({
    setup() {
      model = useCustody(api);
      return () => h('div');
    },
  });
  app.mount(document.createElement('div'));
  disposals.push(() => app.unmount());
  if (!model) throw new Error('fixture failed');
  return model;
}

describe('custody administration', () => {
  it('recovers an uncertain write using the original operation and revision', async () => {
    const api = fixture();
    api.resume.mockRejectedValueOnce(new CustodyError('network', true));
    const model = mount(api);
    const selected = { ...item };
    await settle();
    await model.resume(selected);
    selected.revision = 99;
    await model.resume({ ...item, id: 'another-operation' });
    await model.reload();
    expect(api.resume).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(1);
    await model.recover();
    expect(api.resume).toHaveBeenNthCalledWith(1, item, expect.any(AbortSignal), true);
    expect(api.resume).toHaveBeenNthCalledWith(2, item, expect.any(AbortSignal), true);
    expect(model.recovery.value).toBeNull();
  });

  it('clears private data and the recovery action when permission is revoked', async () => {
    const api = fixture();
    const model = mount(api);
    await settle();
    api.resume.mockRejectedValue(new CustodyError('forbidden'));
    await model.resume(item);
    expect(model.data.value).toBeNull();
    expect(model.recovery.value).toBeNull();
    expect(model.error.value).toBe('forbidden');
  });

  it('discards an old administration read after authentication fails', async () => {
    const api = fixture();
    let finish: ((value: { items: CustodyBinding[]; next_cursor: string }) => void) | undefined;
    api.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockRejectedValueOnce(new CustodyError('unauthenticated'));
    const model = mount(api);
    await model.reload();
    finish?.({ items: [item], next_cursor: '' });
    await settle();
    expect(api.list).toHaveBeenNthCalledWith(2, expect.any(AbortSignal), '', true);
    expect(model.data.value).toBeNull();
    expect(model.error.value).toBe('unauthenticated');
  });

  it('prevents simultaneous mutations and clears recovery state on disposal', async () => {
    const api = fixture();
    let finish: ((value: CustodyBinding) => void) | undefined;
    api.resume.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const model = mount(api);
    await settle();
    const task = model.resume(item);
    await model.resume(item);
    expect(api.resume).toHaveBeenCalledTimes(1);
    disposals.pop()?.();
    finish?.(item);
    await task;
    expect(model.data.value).toBeNull();
    expect(model.recovery.value).toBeNull();
  });
});
