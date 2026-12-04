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
const conflictPattern = new RegExp(contract.components.schemas.ConflictInspection.properties.conflict_ref.pattern);
export const validConflictReference = (reference: string) => conflictPattern.test(reference);

export class QqBindingAdmin {
  constructor(private readonly http: Http) {}

  inspect(owner: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/qq-binding/admin/accounts/${segment(owner)}`, parse.status, { signal });
  }

  inspectConflict(reference: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/qq-binding/admin/conflicts/${segment(reference)}`, parse.conflict, { signal });
  }

  release(owner: string, body: { kind: Part; revision: number }, key: string) {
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
