import { effectScope } from 'vue';
import { expect, it, vi } from 'vitest';
import type { Application, VerificationApi } from './api';
import { useApplicationReview } from './applicationReview';

it('keeps the review drawer mounted while replacing a target and erases previous material immediately', async () => {
  const scope = effectScope();
  const get = vi.fn().mockResolvedValueOnce({ name: 'first' }).mockResolvedValueOnce({ name: 'second' });
  const api = { get, list: async () => ({ items: [] }) } as unknown as VerificationApi;
  const state = scope.run(() => useApplicationReview(api))!;
  const request = { signal: new AbortController().signal, isCurrent: () => true };
  try {
    await state.loadReviewTarget({ id: 'first' } as Application, request);
    state.expiry.value = '2026-12-31';
    const next = state.loadReviewTarget({ id: 'second' } as Application, request);
    expect(state.reviewing.value?.id).toBe('second');
    expect(state.manual.value).toBeUndefined();
    expect(state.expiry.value).toBeUndefined();
    await next;
    expect(state.manual.value?.name).toBe('second');
    get.mockRejectedValueOnce(new Error('network'));
    await expect(state.loadReviewTarget({ id: 'third' } as Application, request)).rejects.toThrow('network');
    expect(state.reviewing.value).toBeUndefined();
    expect(state.manual.value).toBeUndefined();
  } finally {
    scope.stop();
  }
});

it('discards the previous form and expiry on change and skips stale material reads', async () => {
  const controller = new AbortController();
  const request = { signal: controller.signal, isCurrent: () => !controller.signal.aborted };
  const api = {
    get: vi.fn().mockResolvedValue({ name: 'Student' }),
    list: vi.fn().mockResolvedValue({ items: [] }),
    material: vi.fn(),
  };
  const scope = effectScope();
  const review = scope.run(() => useApplicationReview(api as unknown as VerificationApi))!;
  const first = { id: 'first', kind: 'newcomer', revision: 1 } as Application;
  await review.loadReviewTarget(first, request);
  review.expiry.value = '2027-01-01T00:00:00Z';
  expect(review.decisionBody('approve')).toHaveProperty('expires_at');
  expect(review.decisionBody('reject')).toEqual({ revision: 1, decision: 'reject' });
  const pending = review.loadReviewTarget({ ...first, id: 'next' }, request);
  controller.abort();
  await pending;
  expect(api.list).toHaveBeenCalledTimes(1);
  expect(review.reviewing.value).toBeUndefined();
  expect(review.manual.value).toBeUndefined();
  expect(review.expiry.value).toBeUndefined();
  scope.stop();
});
