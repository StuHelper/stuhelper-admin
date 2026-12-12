import { onScopeDispose, ref, shallowRef } from 'vue';
import type { ReadRequest } from '#/shared/composables/async';
import type { Schemas, VerificationApi } from './api';
import { loadReviewPictures, type Picture, revokeReviewPictures } from './material-preview';
import type { Application } from './api';

export function useApplicationReview(api: VerificationApi) {
  const reviewing = shallowRef<Application>();
  const manual = shallowRef<Schemas['ManualInput']>();
  const pictures = ref<Picture[]>([]);
  const expiry = ref<string>();

  function clearReview() {
    reviewing.value = undefined;
    manual.value = undefined;
    expiry.value = undefined;
    revokeReviewPictures(pictures.value);
    pictures.value = [];
  }

  onScopeDispose(clearReview);

  async function loadReviewTarget(row: Application, request: ReadRequest) {
    clearReview();
    const id = encodeURIComponent(row.id);
    const form = await api.get('ManualInput', `/api/v1/admin/verification/applications/${id}/form`, request.signal);
    if (!request.isCurrent()) return;
    const materials = await api.list('Material', `/api/v1/verification/applications/${id}/materials`, { signal: request.signal });
    const items = await loadReviewPictures(
      materials.items.map(({ content_type, id, size }) => ({ id, size, type: content_type })),
      (id, signal) => api.material(id, signal),
      request,
    );
    if (!items) return;
    if (!request.isCurrent()) {
      revokeReviewPictures(items);
      return;
    }
    reviewing.value = row;
    manual.value = form;
    pictures.value = items;
  }

  function decisionBody(decision: Schemas['ReviewInput']['decision']): Schemas['ReviewInput'] | undefined {
    const row = reviewing.value;
    if (!row) return;
    const override = decision === 'approve' && row.kind === 'newcomer' && expiry.value;
    return { decision, revision: row.revision, ...(override ? { expires_at: override } : {}) };
  }

  return { reviewing, manual, pictures, expiry, loadReviewTarget, clearReview, decisionBody };
}
