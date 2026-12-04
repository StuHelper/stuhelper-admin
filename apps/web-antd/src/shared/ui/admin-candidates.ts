import type { components as GroupSchemas } from '#/api/groups.gen';
import type { components as RoleSchemas } from '#/api/platform-admin.gen';
import type { operations, components as SessionSchemas } from '#/api/session.gen';
import type { Http } from '#/shared/api/http';
import type { PageResult } from '#/shared/composables/async';

import { getModules } from '#/features/overview/api';
import { ApiError } from '#/shared/api/errors';
import { schemaOf } from '#/shared/api/schema';

import groupsContract from '../../../../../contracts/groups.openapi.json';
import rolesContract from '../../../../../contracts/platform-admin.openapi.json';
import sessionContract from '../../../../../contracts/session.openapi.json';

export interface Candidate {
  label: string;
  value: string;
}

export type CandidateKind = 'group' | 'module' | 'role' | 'school';
export type SchoolCapability =
  operations['listAdminSchoolOptions']['parameters']['query']['capability'];

const parseSchools = schemaOf<SessionSchemas['schemas']['AdminSchoolOptions']>(
  sessionContract.components.schemas,
  'AdminSchoolOptions',
);
const parseGroups = schemaOf<GroupSchemas['schemas']['GroupSummaryPage']>(
  groupsContract.components.schemas,
  'GroupSummaryPage',
);
const parseRoles = schemaOf<RoleSchemas['schemas']['AdminRolePage']>(
  rolesContract.components.schemas,
  'AdminRolePage',
);

export async function loadSchoolCandidates(
  http: Http,
  capability: SchoolCapability,
  signal: AbortSignal,
) {
  const page = await http.json('/api/v1/admin/school-options', parseSchools, {
    query: { capability },
    signal,
  });
  const items = page.items.map((school) => ({ value: school.id, label: school.name }));
  if (!items.some(({ value }) => value === page.default_school_id)) {
    throw new ApiError('incompatible');
  }
  return { items, defaultSchool: page.default_school_id };
}

export async function loadCandidates(
  http: Http,
  kind: Exclude<CandidateKind, 'school'>,
  term: string,
  cursor: string,
  signal: AbortSignal,
  moduleLabel: (module: string) => string | undefined,
  allowedValues?: readonly string[],
): Promise<PageResult<Candidate>> {
  if (kind === 'module') {
    const modules = await getModules(http, signal);
    const items = modules.flatMap(({ health, id, state }) => {
      const label = moduleLabel(id);
      return state === 'ready' && (!health || health === 'available') && !!label &&
        (!allowedValues || allowedValues.includes(id)) && matchesLabel(label, term)
        ? [{ value: id, label }]
        : [];
    });
    return { items, next: '' };
  }
  if (kind === 'group') {
    const page = await http.json('/api/v1/groups', parseGroups, {
      query: { q: term, cursor, limit: 25 },
      signal,
    });
    return {
      items: page.items.map(({ id, name, number }) => ({
        value: id,
        label: number ? `${name} · ${number}` : name,
      })),
      next: page.next_cursor,
    };
  }
  const page = await http.json('/api/v1/platform/admin/roles', parseRoles, {
    query: { keyword: term, cursor, limit: 25 },
    signal,
  });
  return {
    items: page.items.map(({ id, name }) => ({ value: id, label: name })),
    next: page.next_cursor,
  };
}

export function matchesLabel(label: string, term: string) {
  return label.normalize('NFKC').toLocaleLowerCase().includes(
    term.trim().normalize('NFKC').toLocaleLowerCase(),
  );
}

/** Keep identifiers out of Ant Select's hidden option text and its rendered values. */
export function createCandidateControl() {
  const keys = new Map<string, string>();
  let sequence = 0;
  return {
    options(items: Candidate[]): Candidate[] {
      return items.map(({ label, value }) => {
        let key = keys.get(value);
        if (!key) {
          key = String(++sequence);
          keys.set(value, key);
        }
        return { label, value: key };
      });
    },
    identify(key: string, current: Candidate[]) {
      return current.find(({ value }) => keys.get(value) === key)?.value;
    },
    clear: () => keys.clear(),
  };
}
