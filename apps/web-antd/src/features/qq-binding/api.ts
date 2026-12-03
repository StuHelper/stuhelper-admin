import type { components } from '#/api/qq-binding.gen';

import { type Http, segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/qq-binding.openapi.json';

export type Status = components['schemas']['Status'];
export type Conflict = components['schemas']['ConflictInspection'];
export type Part = 'connect' | 'onebot';
export const parts: Part[] = ['onebot', 'connect'];
export type NumberSettings = components['schemas']['NumberSettings'];

const parse = {
  status: schemaOf<Status>(contract.components.schemas, 'Status'),
  conflict: schemaOf<Conflict>(contract.components.schemas, 'ConflictInspection'),
  settings: schemaOf<NumberSettings>(contract.components.schemas, 'NumberSettings'),
};
const releaseReason = contract.paths['/api/v1/qq-binding/admin/accounts/{owner}/release']
  .post.requestBody.content['application/json'].schema.properties.reason;
const reasonPattern = new RegExp(releaseReason.pattern, 'u');
const conflictPattern = new RegExp(contract.components.schemas.ConflictInspection.properties.conflict_ref.pattern);
export const releaseReasonLimit = releaseReason.maxLength;
export const validReleaseReason = (reason: string) =>
  [...reason].length <= releaseReasonLimit && reasonPattern.test(reason);
export const validConflictReference = (reference: string) => conflictPattern.test(reference);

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

  setSettings(value: NumberSettings, key: string) {
    return this.http.json('/api/v1/qq-binding/admin/settings', parse.settings, { method: 'PATCH', body: value, key });
  }

  settings(signal?: AbortSignal) {
    return this.http.json('/api/v1/qq-binding/admin/settings', parse.settings, { signal });
  }
}

export function useQqBindingAdmin() {
  return new QqBindingAdmin(useHttp());
}
