import type { Ref } from 'vue';
import { ApiError } from '#/shared/api/errors';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import type { AdminDocumentMetadata, useLegalApi } from './api';

export function useVariableImpact(
  api: ReturnType<typeof useLegalApi>,
  impactKey: Ref<string>,
  deny: (cause: ApiError) => void,
) {
  const impactBatchSize = 5;
  return useScopedInfiniteQuery<AdminDocumentMetadata>(
    (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "legal", "VariablesView", "impact", impactKey.value], async (cursor, signal) => {
      const key = impactKey.value;
      const items: AdminDocumentMetadata[] = [];
      let offset = Number(cursor);
      for (let index = 0; index < impactBatchSize; index++) {
        const page = await api.listDocuments(offset, signal, 100);
        items.push(
          ...page.items.filter(
            (version) =>
              version.status === 'published' &&
              version.changed_variables.includes(key),
          ),
        );
        if (page.next_offset === undefined) return { items, next: '' };
        if (page.next_offset <= offset) throw new ApiError('incompatible');
        offset = page.next_offset;
      }
      return { items, next: String(offset) };
    },
    { onDenied: deny },
  );
}
