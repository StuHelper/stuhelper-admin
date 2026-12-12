import { effectScope } from 'vue';
import { expect, it, vi } from 'vitest';
import type { Application, VerificationApi } from './api';
import { useApplicationReview } from './applicationReview';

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
