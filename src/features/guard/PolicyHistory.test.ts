// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { ApiError } from '#/shared/api/errors';
import { createStandaloneApp } from '../../../tests/support/query-app';
import PolicyHistory from './PolicyHistory.vue';

const { audit, history } = vi.hoisted(() => ({ audit: vi.fn(), history: vi.fn() }));
vi.mock('./policyApi', () => ({ useGuardPolicyApi: () => ({ audit, history }) }));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    locale: { value: 'en-US' },
    t: (key: string, params?: { revision: string }) => params?.revision || key,
    te: () => true,
  }),
}));
vi.mock('#/shared/ui/messages', () => ({ useErrorText: () => (value: string) => value }));

it('retries the same guard history cursor, keeps transient failures visible and clears both lists on revocation', async () => {
  const now = '2026-01-01T00:00:00Z';
  const row = (revision: number) => ({ revision, published_at: now });
  history.mockRejectedValueOnce(new ApiError('network'))
    .mockResolvedValueOnce({ items: [row(73)], next_before: 72 })
    .mockRejectedValueOnce(new ApiError('network'))
    .mockResolvedValueOnce({ items: [row(71)], next_before: 70 })
    .mockRejectedValueOnce(new ApiError('forbidden', false, 403));
  audit.mockResolvedValue({ items: [{ sequence: 1, revision: 1, action: 'save', recorded_at: now }] });
  const root = document.createElement('div');
  const app = createStandaloneApp(PolicyHistory);
  app.mount(root);
  const click = (label: string) => {
    const button = [...root.querySelectorAll('button')].find(item => item.textContent?.includes(label));
    expect(button).toBeDefined();
    button!.click();
  };
  try {
    await vi.waitFor(() => expect(root.textContent).toContain('network'));
    click('page.common.retry');
    await vi.waitFor(() => expect(root.textContent).toContain('73'));
    click('page.common.loadMore');
    await vi.waitFor(() => expect(root.textContent).toContain('network'));
    expect(root.textContent).toContain('73');
    click('page.common.retry');
    await vi.waitFor(() => expect(root.textContent).toContain('71'));
    expect(history.mock.calls.map(([, cursor]) => cursor)).toEqual(['', '', '72', '72']);
    expect(root.textContent).toContain('page.accessGuard.history.action.save');
    click('page.common.loadMore');
    await vi.waitFor(() => expect(root.textContent).toContain('forbidden'));
    expect(root.querySelectorAll('li')).toHaveLength(0);
  } finally {
    app.unmount();
  }
});
