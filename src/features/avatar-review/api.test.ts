import { expect, it, vi } from 'vitest';

import { Http } from '#/shared/api/http';
import { mediaSchemas } from '#/shared/api/schemas/media';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { useAvatarReview } from './api';

vi.mock('#/shared/session', () => ({ useHttp: vi.fn() }));

const rejected = {
  id: 'version-1', file_id: 'file-1', upload_id: 'upload-1', number: 1, revision: 3,
  filename: 'avatar.png', content_type: 'image/png', size: 64, uploaded_bytes: 64,
  sha256: 'a'.repeat(64), state: 'rejected', approved: false, cleanup_complete: false,
  upload_expires_at: '2026-12-10T09:00:00Z', retain_until: '2026-12-11T09:00:00Z',
};

it('accepts successful rejection responses for every media review reason', async () => {
  for (const reason of ['policy_violation', 'copyright_violation', 'unreadable_content', 'wrong_course', 'duplicate_content'] as const) {
    const version = { ...rejected, rejection_reason: reason, error_code: `media_rejected_${reason}` };
    const fetcher = vi.fn(async () => Response.json(version));
    vi.mocked(useHttp).mockReturnValue(new Http(fetcher));
    const api = useAvatarReview();
    await expect(api.decide(version.id, { approved: false, reason }, 'review-1')).resolves.toEqual(version);
    expect(fetcher).toHaveBeenCalledOnce();
  }
});

it('recognizes screening and upload failures but refuses an undeclared version error', () => {
  const parse = parseSchema(mediaSchemas, 'Version');
  const screened = { ...rejected, rejection_reason: 'policy_violation', error_code: 'media_screening_rejected', uploaded_bytes: 0 };
  const oversized = { ...rejected, state: 'created', error_code: 'media_upload_too_large', uploaded_bytes: 0 };
  expect(parse(screened)).toEqual(screened);
  expect(parse(oversized)).toEqual(oversized);
  expect(() => parse({ ...screened, error_code: 'media_rejected_unknown' })).toThrow();
});
