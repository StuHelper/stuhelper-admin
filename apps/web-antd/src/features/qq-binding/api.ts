import type { components } from '#/api/qq-binding.gen';

import { type Http, segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/qq-binding.openapi.json';

export type Status = components['schemas']['Status'];
export type Conflict = components['schemas']['ConflictInspection'];
export type CodeGuideBotName = components['schemas']['CodeGuideBotName'];
type CodeGuideBotNames = components['schemas']['CodeGuideBotNames'];
export type ConnectSettings = components['schemas']['ConnectSettings'];
export type ConnectSettingsInput = components['schemas']['ConnectSettingsInput'];
export type Part = 'connect' | 'onebot';
export const parts: Part[] = ['onebot', 'connect'];
export type NumberSettings = components['schemas']['NumberSettings'];

const parse = {
  codeGuideBotName: schemaOf<CodeGuideBotName>(contract.components.schemas, 'CodeGuideBotName'),
  codeGuideBotNames: schemaOf<CodeGuideBotNames>(contract.components.schemas, 'CodeGuideBotNames'),
  status: schemaOf<Status>(contract.components.schemas, 'Status'),
  conflict: schemaOf<Conflict>(contract.components.schemas, 'ConflictInspection'),
  connectSettings: schemaOf<ConnectSettings>(contract.components.schemas, 'ConnectSettings'),
  settings: schemaOf<NumberSettings>(contract.components.schemas, 'NumberSettings'),
};
const conflictPattern = new RegExp(contract.components.schemas.ConflictInspection.properties.conflict_ref.pattern);
export const validConflictReference = (reference: string) => conflictPattern.test(reference);

export class QqBindingAdmin {
  constructor(private readonly http: Http) {}

  codeGuideBotNames(signal?: AbortSignal) {
    return this.http.json('/api/v1/qq-binding/admin/code-guide/bots', parse.codeGuideBotNames, { signal });
  }

  connectSettings(signal?: AbortSignal) {
    return this.http.json('/api/v1/qq-binding/admin/connect-settings', parse.connectSettings, { signal });
  }

  inspect(owner: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/qq-binding/admin/accounts/${segment(owner)}`, parse.status, { signal });
  }

  inspectConflict(reference: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/qq-binding/admin/conflicts/${segment(reference)}`, parse.conflict, { signal });
  }

  release(owner: string, body: { kind: Part; revision: number }, key: string) {
    return this.http.json(`/api/v1/qq-binding/admin/accounts/${segment(owner)}/release`, parse.status, { method: 'POST', body, key });
  }

  setCodeGuideBotName(value: CodeGuideBotName, key: string) {
    return this.http.json('/api/v1/qq-binding/admin/code-guide/bots', parse.codeGuideBotName, { method: 'PATCH', body: value, key });
  }

  setConnectSettings(value: ConnectSettingsInput, key: string) {
    return this.http.json('/api/v1/qq-binding/admin/connect-settings', parse.connectSettings, { method: 'PATCH', body: value, key });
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
