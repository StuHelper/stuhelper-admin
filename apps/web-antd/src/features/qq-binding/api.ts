import type { components } from '#/api/qq-binding.gen';

import { type Http, segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/qq-binding.openapi.json';

export type Status = components['schemas']['Status'];
export type Conflict = components['schemas']['ConflictInspection'];
export type Part = 'connect' | 'official' | 'onebot';
export const parts: Part[] = ['onebot', 'connect', 'official'];

const parse = {
  status: schemaOf<Status>(contract.components.schemas, 'Status'),
  conflict: schemaOf<Conflict>(contract.components.schemas, 'ConflictInspection'),
};
const releaseReason = contract.paths['/api/v1/qq-binding/admin/accounts/{owner}/release']
  .post.requestBody.content['application/json'].schema.properties.reason;
const reasonPattern = new RegExp(releaseReason.pattern, 'u');
const conflictPattern = new RegExp(contract.components.schemas.ConflictInspection.properties.conflict_ref.pattern);
export const releaseReasonLimit = releaseReason.maxLength;
export const validReleaseReason = (reason: string) =>
  [...reason].length <= releaseReasonLimit && reasonPattern.test(reason);
export const validConflictReference = (reference: string) => conflictPattern.test(reference);

/**
 * QQ binding administration. A lookup returns the three parts with a masked QQ
 * number, never openid or unionid, and is audited. Releasing a part makes the
 * account's binding incomplete and keeps the other two parts.
 */
export class QqBindingAdmin {
  constructor(private readonly http: Http) {}

  inspect(owner: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/qq-binding/admin/accounts/${segment(owner)}`, parse.status, { signal });
  }

  inspectConflict(reference: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/qq-binding/admin/conflicts/${segment(reference)}`, parse.conflict, { signal });
  }

  release(owner: string, body: { kind: Part; reason: string; revision: number }, key: string) {
    return this.http.json(`/api/v1/qq-binding/admin/accounts/${segment(owner)}/release`, parse.status, { method: 'POST', body, key });
  }
}

export function useQqBindingAdmin() {
  return new QqBindingAdmin(useHttp());
}
