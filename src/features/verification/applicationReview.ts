import { onScopeDispose, ref, shallowRef } from 'vue';
import type { ReadRequest } from '#/shared/composables/async';
import type { Application, Schemas, VerificationApi } from './api';
import { loadReviewPictures, type Picture, revokeReviewPictures } from './material-preview';

/** Replace the contents of the open drawer without keeping the previous applicant's form visible. */
export function useReviewTarget<Form>(
  api: VerificationApi,
  read: (id: string, signal: AbortSignal) => Promise<{ form: Form; materials: Picture[] }>,
) {
  const reviewing = shallowRef<Application>();
  const form = shallowRef<Form>();
  const pictures = ref<Picture[]>([]);
  const expiry = ref<string>();

  function clearReview() {
    reviewing.value = undefined;
    form.value = undefined;
    expiry.value = undefined;
    revokeReviewPictures(pictures.value);
    pictures.value = [];
  }
  onScopeDispose(clearReview);

  async function loadReviewTarget(row: Application, request: ReadRequest) {
    clearReview();
    reviewing.value = row;
    try {
      const result = await read(encodeURIComponent(row.id), request.signal);
      if (!request.isCurrent()) return;
      const items = await loadReviewPictures(result.materials, (id, signal) => api.material(id, signal), request);
      if (!items) return;
      if (!request.isCurrent() || reviewing.value !== row) {
        revokeReviewPictures(items);
        return;
      }
      form.value = result.form;
      pictures.value = items;
    } catch (failure) {
      if (request.signal.aborted) return;
      if (request.isCurrent() && reviewing.value === row) clearReview();
      throw failure;
    } finally {
      if (!request.isCurrent() && reviewing.value === row) clearReview();
    }
  }
  return { reviewing, form, pictures, expiry, loadReviewTarget, clearReview };
}

export function useApplicationReview(api: VerificationApi) {
  const { reviewing, form: manual, pictures, expiry, loadReviewTarget, clearReview } = useReviewTarget(api, async (id, signal) => {
    const form = await api.get('ManualInput', `/api/v1/admin/verification/applications/${id}/form`, signal);
    signal.throwIfAborted();
    const materials = await api.list('Material', `/api/v1/verification/applications/${id}/materials`, { signal });
    return { form, materials: materials.items.map(({ content_type, id, size }) => ({ id, size, type: content_type })) };
  });

  function decisionBody(decision: Schemas['ReviewInput']['decision']): Schemas['ReviewInput'] | undefined {
    const row = reviewing.value;
    if (!row || !manual.value) return;
    const override = decision === 'approve' && row.kind === 'newcomer' && expiry.value;
    return { decision, revision: row.revision, ...(override ? { expires_at: override } : {}) };
  }

  return { reviewing, manual, pictures, expiry, loadReviewTarget, clearReview, decisionBody };
}
