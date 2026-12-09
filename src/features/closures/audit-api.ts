import type { components } from '@stuhelper/sdk/generated/session';

import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { sessionSchemas } from '#/shared/api/schemas/session';

export type ClosureAuditEvent = components['schemas']['ClosureAuditEvent'];
type ClosureAuditPage = components['schemas']['ClosureEventPage'];

const parse = parseSchema<ClosureAuditPage>(sessionSchemas, 'ClosureEventPage');

export function useClosureAudit() {
  const http = useHttp();

  return async (closureId: string, after: string, signal: AbortSignal) => {
    const page = await http.json('/api/v1/profiles/admin/closures/audit', parse, {
      query: { closure_id: closureId || undefined, after: after || undefined, limit: 50 },
      signal,
    });
    return { items: page.items, next: page.next_cursor ?? '' };
  };
}
