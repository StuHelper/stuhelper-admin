import type { components } from '#/api/session.gen';

import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/session.openapi.json';

export type ClosureAuditEvent = components['schemas']['ClosureAuditEvent'];
type ClosureAuditPage = components['schemas']['ClosureEventPage'];

const parse = schemaOf<ClosureAuditPage>(contract.components.schemas, 'ClosureEventPage');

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
