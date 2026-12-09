import type { components } from '@stuhelper/sdk/generated/session';
import type { SchoolCapability } from '#/shared/ui/admin-candidates';

import { computed } from 'vue';

import { ApiError } from '#/shared/api/errors';
import { sessionSchemas } from '#/shared/api/schemas/session';
import { parseSchema } from '#/shared/api/validate';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { useHttp } from '#/shared/session';

export type SchoolOption = components['schemas']['AdminSchoolOption'];

const parseSchoolOptions = parseSchema<components['schemas']['AdminSchoolOptions']>(
  sessionSchemas,
  'AdminSchoolOptions',
);

const probeCapabilities: readonly SchoolCapability[] = [
  'moderation.review',
  'verification.console',
  'catalog.maintain',
  'platform.authorization.manage',
  'resources.manage',
  'billing.manage',
];

export function useSchoolScope() {
  const raw = useOptionalRouteQuery('school', '', 'replace');
  const schoolId = computed({
    get: () => (typeof raw.value === 'string' ? raw.value.trim() : ''),
    set: (value: string) => {
      const clean = value.trim();
      raw.value = clean;
    },
  });
  return { schoolId };
}

export async function fetchSchoolOptions(
  http: ReturnType<typeof useHttp>,
  query = '',
  signal?: AbortSignal,
): Promise<SchoolOption[]> {
  const needle = query.trim().normalize('NFKC').toLocaleLowerCase();
  const settled = await Promise.allSettled(
    probeCapabilities.map((capability) =>
      http.json('/api/v1/admin/school-options', parseSchoolOptions, {
        query: { capability },
        signal,
        timeout: 5000,
      }),
    ),
  );
  const byId = new Map<string, SchoolOption>();
  let anySucceeded = false;
  let fatalError: unknown;
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      anySucceeded = true;
      for (const item of outcome.value.items ?? []) {
        if (!byId.has(item.id)) byId.set(item.id, item);
      }
    } else {
      const err = outcome.reason;
      if (!(err instanceof ApiError && (err.status === 403 || err.status === 404))) {
        fatalError ??= err;
      }
    }
  }
  if (!anySucceeded && fatalError) {
    throw fatalError;
  }
  const items = [...byId.values()];
  if (!needle) return items;
  return items.filter(
    (item) =>
      item.name.normalize('NFKC').toLocaleLowerCase().includes(needle) ||
      item.id.normalize('NFKC').toLocaleLowerCase().includes(needle),
  );
}
