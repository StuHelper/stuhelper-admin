import { effectScope, reactive } from 'vue';

import { expect, it, vi } from 'vitest';

import { usePagedSearch } from './pagination';

it('uses the submitted filters for later pages and resumes the same search after a reload', async () => {
  const form = reactive({ text: 'original', state: 'waiting' });
  const load = vi.fn(async (query: typeof form, after: string) => ({
    items: [query],
    next: after ? '' : 'cursor',
  }));
  const scope = effectScope();
  try {
    const page = scope.run(() => usePagedSearch(() => ({ ...form }), load))!;
    await page.search();
    Object.assign(form, { text: 'edited', state: 'failed' });
    await page.loadMore();
    await page.reload();
    await page.search();
    expect(load.mock.calls).toEqual([
      [{ text: 'original', state: 'waiting' }, '', expect.any(AbortSignal)],
      [{ text: 'original', state: 'waiting' }, 'cursor', expect.any(AbortSignal)],
      [{ text: 'original', state: 'waiting' }, '', expect.any(AbortSignal)],
      [{ text: 'edited', state: 'failed' }, '', expect.any(AbortSignal)],
    ]);
    expect(page.items.value).toEqual([{ text: 'edited', state: 'failed' }]);
  } finally {
    scope.stop();
  }
});
