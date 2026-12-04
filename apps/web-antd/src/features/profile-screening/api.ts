import type { components } from '#/api/profiles.gen';

import { segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/profiles.openapi.json';

type Schemas = components['schemas'];
export type ScreeningSettings = Schemas['ProfileScreeningSettings'];
export type NicknameReview = Schemas['NicknameReviewItem'];
export type NicknameDecision = 'approve' | 'reject';

const parseSettings = schemaOf<ScreeningSettings>(contract.components.schemas, 'ProfileScreeningSettings');
const parseQueue = schemaOf<Schemas['NicknameReviewPage']>(contract.components.schemas, 'NicknameReviewPage');
const parseDecision = schemaOf<Schemas['NicknameReviewReceipt']>(contract.components.schemas, 'NicknameReviewReceipt');

export function useProfileScreening() {
  const http = useHttp();
  const settingsPath = '/api/v1/profiles/admin/screening';
  const reviewsPath = '/api/v1/profiles/admin/nickname-reviews';

  function settings(signal?: AbortSignal) {
    return http.json(settingsPath, parseSettings, { signal });
  }

  function save(body: ScreeningSettings, key: string) {
    return http.json(settingsPath, parseSettings, { method: 'PUT', body, key });
  }

  async function list(after: string, signal: AbortSignal, limit = 50) {
    const page = await http.json(reviewsPath, parseQueue, {
      query: { after: after || undefined, limit }, signal,
    });
    return { items: page.items, next: page.next_cursor ?? '' };
  }

  function decide(id: string, decision: NicknameDecision, key: string) {
    return http.json(`${reviewsPath}/${segment(id)}/decisions`, parseDecision, {
      method: 'POST', body: { decision }, key,
    });
  }

  return { decide, list, save, settings };
}
