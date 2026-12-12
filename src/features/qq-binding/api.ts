import type { components } from '@stuhelper/sdk/generated/qq-binding';

import { type Http, segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { qq_bindingSchemas } from '#/shared/api/schemas/qq-binding';

export type Status = components['schemas']['Status'];
export type Conflict = components['schemas']['ConflictInspection'];
export type BotReplySettings = components['schemas']['BotReplySettings'];
export type BotReplySettingsUpdate = components['schemas']['BotReplySettingsUpdate'];
export type BotReplyTemplates = components['schemas']['BotReplyTemplates'];
type BotReplySettingsList = components['schemas']['BotReplySettingsList'];
export type BotReplyLocale = keyof BotReplyTemplates;
export type BotReplyOutcome = keyof components['schemas']['BotReplyTemplateSet'];
export const botReplyLocales: BotReplyLocale[] = [
  'zh-CN',
  'en-US',
  'fr-FR',
  'ru-RU',
  'ja-JP',
  'ko-KR',
  'es-ES',
  'ar-EG',
];
export const botReplyOutcomes: BotReplyOutcome[] = [
  'success',
  'invalid',
  'already_bound',
  'conflict',
  'conflict_with_ref',
  'rate_limited',
  'unavailable',
  'notice',
];
export type CodeGuideBotName = components['schemas']['CodeGuideBotName'];
type CodeGuideBotNames = components['schemas']['CodeGuideBotNames'];
export type ConnectSettings = components['schemas']['ConnectSettings'];
export type ConnectSettingsInput = components['schemas']['ConnectSettingsInput'];
export type Part = 'connect' | 'onebot';
export const parts: Part[] = ['onebot', 'connect'];
export type NumberSettings = components['schemas']['NumberSettings'];

const parse = {
  botReplySettings: parseSchema<BotReplySettings>(qq_bindingSchemas, 'BotReplySettings'),
  botReplySettingsList: parseSchema<BotReplySettingsList>(qq_bindingSchemas, 'BotReplySettingsList'),
  codeGuideBotName: parseSchema<CodeGuideBotName>(qq_bindingSchemas, 'CodeGuideBotName'),
  codeGuideBotNames: parseSchema<CodeGuideBotNames>(qq_bindingSchemas, 'CodeGuideBotNames'),
  status: parseSchema<Status>(qq_bindingSchemas, 'Status'),
  conflict: parseSchema<Conflict>(qq_bindingSchemas, 'ConflictInspection'),
  connectSettings: parseSchema<ConnectSettings>(qq_bindingSchemas, 'ConnectSettings'),
  settings: parseSchema<NumberSettings>(qq_bindingSchemas, 'NumberSettings'),
};
const conflictPattern = /^QQC-[A-Z2-7]{16}$/;
export const validConflictReference = (reference: string) => conflictPattern.test(reference);

export class QqBindingAdmin {
  constructor(private readonly http: Http) {}

  botReplySettings(signal?: AbortSignal) {
    return this.http.json('/api/v1/qq-binding/admin/bot-replies/bots', parse.botReplySettingsList, { signal });
  }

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

  setBotReplySettings(value: BotReplySettingsUpdate, key: string) {
    return this.http.json('/api/v1/qq-binding/admin/bot-replies/bots', parse.botReplySettings, { method: 'PATCH', body: value, key });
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
