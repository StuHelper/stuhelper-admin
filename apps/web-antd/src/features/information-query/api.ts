import type { components } from '#/api/information-query.gen';

import { parseAccountIdentifier } from '#/shared/account-jump';
import { ApiError } from '#/shared/api/errors';
import { type Http } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/information-query.openapi.json';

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
export type QuerySettings = Schemas['InformationQuerySettings'];
export type QuerySettingsUpdate = Schemas['InformationQuerySettingsUpdate'];
type SearchInput = Partial<Pick<Schemas['UserSearchRequest'], 'limit' | 'mode'>> & Pick<Schemas['UserSearchRequest'], 'query'>;
export type Domain = Query['domains'][number];
export type Sensitive = NonNullable<Query['fields']>[number];

export function userFromJump(target: { nickname?: string; principalKey: string; shortId?: string }): UserMatch {
  return { account: target.principalKey, nickname: target.nickname ?? '', short_id: target.shortId ?? '' };
}

const schemas = contract.components.schemas;
const parse = {
  preview: schemaOf<BatchPreviewResult>(schemas, 'BatchPreviewResult'),
  capabilities: schemaOf<Schemas['Capabilities']>(schemas, 'Capabilities'),
  audit: schemaOf<AuditPage>(schemas, 'AuditPage'),
  result: schemaOf<Result>(schemas, 'Result'),
  settings: schemaOf<QuerySettings>(schemas, 'InformationQuerySettings'),
  users: schemaOf<Schemas['UserSearchResult']>(schemas, 'UserSearchResult'),
};

export const settingsRetention = schemas.InformationQuerySettingsUpdate.properties.retention_months;
export const auditActions = schemas.AuditFilter.properties.action.enum;
export const auditResults = schemas.AuditFilter.properties.result.enum;
export const auditChannels = schemas.AuditFilter.properties.channel.enum;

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
    const detail = error.detail;
    if (detail && typeof detail === 'object' && 'reason' in detail && detail.reason === 'catalog_self_only' && 'domain' in detail && detail.domain === 'catalog') {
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
