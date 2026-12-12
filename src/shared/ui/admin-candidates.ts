import type { components as GroupSchemas } from '@stuhelper/sdk/generated/groups';
import type { components as RoleSchemas } from '@stuhelper/sdk/generated/platform-admin';
import type { operations, components as SessionSchemas } from '@stuhelper/sdk/generated/session';
import type { Http } from '#/shared/api/http';
import type { PageResult } from '#/shared/composables/async';

import { getModules } from '#/features/overview/api';
import { ApiError } from '#/shared/api/errors';
import { parseSchema } from '#/shared/api/validate';

import { groupsSchemas } from '#/shared/api/schemas/groups';
import { platform_adminSchemas } from '#/shared/api/schemas/platform-admin';
import { sessionSchemas } from '#/shared/api/schemas/session';

export interface Candidate {
  label: string;
  value: string;
}

export type CandidateKind = 'group' | 'module' | 'role' | 'school';
export type SchoolCapability =
  operations['listAdminSchoolOptions']['parameters']['query']['capability'];

const parseSchools = parseSchema<SessionSchemas['schemas']['AdminSchoolOptions']>(
  sessionSchemas,
  'AdminSchoolOptions',
);
const parseGroups = parseSchema<GroupSchemas['schemas']['GroupSummaryPage']>(
  groupsSchemas,
  'GroupSummaryPage',
);
const parseRoles = parseSchema<RoleSchemas['schemas']['AdminRolePage']>(
  platform_adminSchemas,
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
