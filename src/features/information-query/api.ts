import type { components } from '@stuhelper/sdk/generated/information-query';

import { parseAccountIdentifier } from '#/shared/account-jump';
import { ApiError } from '#/shared/api/errors';
import { type Http } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { information_querySchemas } from '#/shared/api/schemas/information-query';

type Schemas = components['schemas'];
export type Query = Schemas['Query'];
export type Scope = Schemas['Scope'];
export type Record = Schemas['Record'];
export type Candidate = Schemas['Candidate'];
export type CandidateGroup = Schemas['CandidateGroup'];
export type Field = Schemas['Field'];
export type Result = Schemas['Result'];
export type BatchPreviewRequest = Schemas['BatchPreviewRequest'];
export type BatchPreviewResult = Schemas['BatchPreviewResult'];
export type Audit = Schemas['Audit'];
export type AuditFilter = Schemas['AuditFilter'];
export type AuditPage = Schemas['AuditPage'];
export type UserMatch = Schemas['UserMatch'];
export interface AuthorizedBotGroup {
  platform: 'official' | 'onebot';
  group_id: string;
  school: string;
  label?: string;
}
export type QuerySettings = Omit<Schemas['InformationQuerySettings'], 'authorized_groups'> & {
  authorized_groups: AuthorizedBotGroup[];
};
export type QuerySettingsUpdate = Omit<Schemas['InformationQuerySettingsUpdate'], 'authorized_groups'> & {
  authorized_groups: AuthorizedBotGroup[];
};
type SearchInput = Partial<Pick<Schemas['UserSearchRequest'], 'limit' | 'mode'>> & Pick<Schemas['UserSearchRequest'], 'query'>;
export type Domain = Query['domains'][number];
export type Sensitive = NonNullable<Query['fields']>[number];

export function userFromJump(target: { nickname?: string; principalKey: string; shortId?: string }): UserMatch {
  return { account: target.principalKey, nickname: target.nickname ?? '', short_id: target.shortId ?? '' };
}

const schemas = information_querySchemas;
const parse = {
  preview: parseSchema<BatchPreviewResult>(schemas, 'BatchPreviewResult'),
  capabilities: parseSchema<Schemas['Capabilities']>(schemas, 'Capabilities'),
  audit: parseSchema<AuditPage>(schemas, 'AuditPage'),
  result: parseSchema<Result>(schemas, 'Result'),
  settings: parseSchema<QuerySettings>(schemas, 'InformationQuerySettings'),
  users: parseSchema<Schemas['UserSearchResult']>(schemas, 'UserSearchResult'),
};

export const settingsRetention = { minimum: 12, maximum: 120 } as const;
export const auditActions = [
  'query',
  'query.rejected',
  'audit.query',
  'audit.rejected',
  'provider.query',
  'batch.preview',
  'users.search',
  'settings.update',
  'unknown',
] as const;
export const auditResults = [
  'success',
  'denied',
  'invalid_request',
  'unauthenticated',
  'unavailable',
  'unknown',
] as const;
export const auditChannels = ['admin', 'bot_private', 'bot_group', 'unknown'] as const;

export const domains: Domain[] = ['profiles', 'verification', 'catalog', 'reviews', 'resources', 'billing', 'groups'];
export const sensitive: Sensitive[] = ['identity', 'document', 'material', 'refund_payee'];
export const kinds: Query['kind'][] = ['name', 'student_id', 'staff_id', 'qq', 'account'];
export const pageSize = 50;

/** One person per candidate: the same account across pages stays one group. */
export const candidateKey = (candidate: Candidate) => `${candidate.source}:${candidate.account}:${candidate.changed_at}`;

/**
 * Append a page of candidate groups. The server continues a candidate's records on the
 * next page under the same candidate, so its records join the group already shown.
 */
export function mergeGroups(shown: CandidateGroup[], page: CandidateGroup[]) {
  const merged = new Map<string, CandidateGroup>();
  for (const group of [...shown, ...page]) {
    const key = candidateKey(group.candidate);
    const existing = merged.get(key);
    if (existing) {
      existing.items.push(...group.items);
      existing.has_more = group.has_more;
    } else merged.set(key, { ...group, items: [...group.items] });
  }
  return [...merged.values()];
}

/**
 * Cross-module information lookup. Names, student IDs and QQ numbers resolve to
 * candidate accounts first; same-named people stay separate candidates and a past QQ
 * binding is marked historical, never shown as the current owner. The server checks every domain, scope and
 * sensitive category against the viewer's current grants and records each query,
 * including refusals, before releasing any result. Both calls are POST reads: a
 * repeated query is safe and is recorded again.
 */
function queryFailure(error: unknown): never {
  if (error instanceof ApiError && error.status === 403) {
    const detail = error.details;
    if (detail?.reason === 'catalog_self_only' && detail.domain === 'catalog') {
      throw new ApiError('catalog_self_only', false, 403);
    }
  }
  throw error;
}

export class InformationQuery {
  constructor(private readonly http: Http) {}

  audit(body: AuditFilter, signal?: AbortSignal) {
    return this.http.json('/api/v1/information-query/audit/query', parse.audit, { method: 'POST', body, signal });
  }

  capabilities(signal?: AbortSignal) {
    return this.http.json('/api/v1/information-query/capabilities', (value, headers) => {
      const capabilities = parse.capabilities(value);
      const account = headers.get('StuHelper-Account-Key');
      if (account) {
        const target = parseAccountIdentifier(account);
        if (!target.issuer || target.principalKey !== account) throw new ApiError('incompatible');
      }
      return { ...capabilities, account };
    }, { method: 'POST', body: {}, signal });
  }

  preview(body: BatchPreviewRequest, signal?: AbortSignal) {
    return this.http.json('/api/v1/information-query/preview', parse.preview, { method: 'POST', body, signal }).catch(queryFailure);
  }

  query(body: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/information-query/query', parse.result, { method: 'POST', body, signal }).catch(queryFailure);
  }

  searchUsers(body: SearchInput, signal?: AbortSignal) {
    return this.http.json('/api/v1/information-query/users/search', parse.users, { method: 'POST', body, signal });
  }

  settings(signal?: AbortSignal) {
    return this.http.json('/api/v1/information-query/admin/settings', parse.settings, { signal });
  }

  updateSettings(body: QuerySettingsUpdate, key: string) {
    return this.http.json('/api/v1/information-query/admin/settings', parse.settings, { method: 'PUT', body, key });
  }
}

export function useInformationQuery() {
  return new InformationQuery(useHttp());
}
