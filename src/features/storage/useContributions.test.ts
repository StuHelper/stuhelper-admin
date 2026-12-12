// @vitest-environment happy-dom
import { createStandaloneApp } from '../../../tests/support/query-app';
import { h, nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ContributionError, parseContribution, parsePage } from '@stuhelper/sdk/domains/storage';

import example from '../../../tests/fixtures/contribution.example.json';
import { useContributions } from './useContributions';

const disposals: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
});
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await nextTick();
}
function fixture() {
  return {
    list: vi.fn().mockResolvedValue(parsePage(example.page)),
    execute: vi.fn(),
  };
}
function mount(api: ReturnType<typeof fixture>) {
  let model: ReturnType<typeof useContributions> | undefined;
  const app = createStandaloneApp({
    setup() {
      model = useContributions(api);
      return () => h('div');
    },
  });
  app.mount(document.createElement('div'));
  disposals.push(() => app.unmount());
  if (!model) throw new Error('fixture failed');
  return model;
}

describe('contribution administration', () => {
  it('keeps the confirmed target, revision and key when retrying an uncertain write', async () => {
    const api = fixture();
    api.execute.mockRejectedValueOnce(new ContributionError('network', true)).mockResolvedValue(undefined);
    const model = mount(api);
    await settle();
    model.prepare('fixture-contribution', 1);
    model.prepare('another-contribution', 99);
    await model.submit();
    model.cancel();
    await model.reload();
    expect(model.uncertain.value).toBe(true);
    expect(api.list).toHaveBeenCalledTimes(1);
    await model.submit();
    expect(api.execute).toHaveBeenCalledTimes(2);
    expect(api.execute.mock.calls[0]?.[0]).toMatchObject({
      kind: 'retry', id: 'fixture-contribution', body: { revision: 1 },
      key: expect.any(String),
    });
    expect(api.execute.mock.calls[1]?.[0]).toEqual(api.execute.mock.calls[0]?.[0]);
    expect(model.pending.value).toBeNull();
    expect(model.completed.value).toBe(true);
  });

  it('clears private data when permission is revoked', async () => {
    const api = fixture();
    const model = mount(api);
    await settle();
    api.execute.mockRejectedValue(new ContributionError('forbidden'));
    model.prepare('id', 1);
    await model.submit();
    expect(model.data.value).toBeNull();
    expect(model.pending.value).toBeNull();
    expect(model.error.value).toBe('forbidden');
  });

  it('discards an old administration read after authentication fails', async () => {
    const api = fixture();
    let resolve: ((value: ReturnType<typeof parsePage>) => void) | undefined;
    api.list.mockImplementationOnce(() => new Promise(r => { resolve = r; }))
      .mockRejectedValueOnce(new ContributionError('unauthenticated'));
    const model = mount(api);
    await model.reload();
    resolve?.(parsePage(example.page));
    await settle();
    expect(api.list).toHaveBeenNthCalledWith(2, expect.any(AbortSignal), '', true);
    expect(model.data.value).toBeNull();
    expect(model.error.value).toBe('unauthenticated');
  });

  it('keeps the operations record when the provider has no successful quota observation', () => {
    const item = example.page.items[0];
    const parsed = parseContribution({
      ...item,
      observation: { ...item?.observation, observed_at: null },
    });
    expect(parsed.observation).toEqual({ ...item?.observation, observed_at: null });
  });

  it('blocks parallel submits and clears on disposal', async () => {
    const api = fixture();
    let resolve: (() => void) | undefined;
    api.execute.mockImplementation(() => new Promise<void>(r => { resolve = r; }));
    const model = mount(api);
    await settle();
    model.prepare('id', 1);
    const first = model.submit();
    await model.submit();
    expect(api.execute).toHaveBeenCalledTimes(1);
    disposals.pop()?.();
    resolve?.();
    await first;
    expect(model.data.value).toBeNull();
    expect(model.pending.value).toBeNull();
  });
});
