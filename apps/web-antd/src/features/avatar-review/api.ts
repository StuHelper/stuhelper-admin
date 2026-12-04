import type { components } from '#/api/media.gen';

import { ApiError } from '#/shared/api/errors';
import { segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/media.openapi.json';

type Schemas = components['schemas'];
export type PendingAvatar = Schemas['PendingProfileAvatarReview'];
export type AvatarDecision = { approved: false; reason: Schemas['RejectionReason'] } | { approved: true };

const parsePage = schemaOf<Schemas['PendingProfileAvatarReviewPage']>(contract.components.schemas, 'PendingProfileAvatarReviewPage');
const parseVersion = schemaOf<Schemas['Version']>(contract.components.schemas, 'Version');
const previewTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maxAvatarSize = 20 * 1024 * 1024;

export function useAvatarReview() {
  const http = useHttp();

  async function list(cursor: string, signal: AbortSignal, limit = 50) {
    const page = await http.json('/api/v1/media/review/profile-avatars', parsePage, {
      query: { cursor: cursor || undefined, limit },
      signal,
    });
    return { items: page.items, next: page.next_cursor ?? '' };
  }

  async function preview(candidate: PendingAvatar, signal: AbortSignal) {
    const { content_type, id, size } = candidate;
    if (!previewTypes.has(content_type) || !Number.isSafeInteger(size) || size < 1 || size > maxAvatarSize) {
      throw new ApiError('incompatible');
    }
    const bytes = await http.blob(`/api/v1/media/versions/${segment(id)}/review-content`, size, {
      redirect: 'error',
      signal,
    });
    if (bytes.size !== size) throw new ApiError('incompatible');
    // Media returns reviewed content as an attachment. Its scoped queue
    // describes the actual, verified image MIME type used by this preview.
    return new Blob([bytes], { type: content_type });
  }

  async function decide(id: string, choice: AvatarDecision, key: string) {
    const action = choice.approved ? 'approval' : 'rejection';
    return http.json(`/api/v1/media/versions/${segment(id)}/${action}`, parseVersion, {
      method: 'POST',
      key,
      body: choice.approved ? undefined : { reason: choice.reason },
    });
  }

  return { decide, list, preview };
}
