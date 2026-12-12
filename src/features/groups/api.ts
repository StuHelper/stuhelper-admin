import type { components } from '@stuhelper/sdk/generated/groups';

import { type Http, segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { groupsSchemas } from '#/shared/api/schemas/groups';

type Schemas = components['schemas'];
export type GroupSummary = Schemas['GroupSummary'];
export type GroupConfig = Schemas['GroupConfig'];
export type GroupConfigInput = Schemas['GroupConfigInput'];
export type ArchiveSettings = Schemas['ArchiveSettings'];
export type ArchiveSettingsInput = Schemas['ArchiveSettingsInput'];
export type ArchiveSettingsRead = Schemas['ArchiveSettingsRead'];
export type GovernanceFlags = NonNullable<Schemas['GovernanceFlags']>;
export type GovernancePolicy = NonNullable<Schemas['GovernancePolicy']>;
export type GovernancePolicyInput = Schemas['GovernancePolicyInput'];
export type GovernancePolicyView = Schemas['GovernancePolicyView'];
export type Member = Schemas['Member'];
export type Action = Schemas['Action'];
export type Report = Schemas['Report'];
export type Hit = Schemas['Hit'];
export type Blacklist = Schemas['Blacklist'];
export type CommandResult = Schemas['Result'];

/** Management commands this page sends; each kind has its own required fields in the contract. */
export type ManageCommand =
  | Schemas['BlacklistCommand']
  | Schemas['CancelActionCommand']
  | Schemas['ExemptCommand']
  | Schemas['ExtendCommand']
  | Schemas['KickCommand']
  | Schemas['MuteCommand']
  | Schemas['RecheckCommand']
  | Schemas['RetryActionCommand']
  | Schemas['UnblacklistCommand']
  | Schemas['UnexemptCommand']
  | Schemas['UnmuteCommand']
  | Schemas['WarnCommand'];

const schemas = groupsSchemas;
const archiveSettingsPath = '/api/v1/groups/operations/archive-settings';
const parse = {
  action: parseSchema<Action>(schemas, 'Action'),
  actions: parseSchema<Schemas['ActionPage']>(schemas, 'ActionPage'),
  archiveSettings: parseSchema<ArchiveSettings>(schemas, 'ArchiveSettings'),
  archiveStatus: parseSchema<ArchiveSettingsRead>(schemas, 'ArchiveSettingsRead'),
  blacklist: parseSchema<Schemas['BlacklistPage']>(schemas, 'BlacklistPage'),
  config: parseSchema<GroupConfig>(schemas, 'GroupConfig'),
  governancePolicy: parseSchema<GovernancePolicy>(schemas, 'GovernancePolicy'),
  governanceView: parseSchema<GovernancePolicyView>(schemas, 'GovernancePolicyView'),
  groups: parseSchema<Schemas['GroupSummaryPage']>(schemas, 'GroupSummaryPage'),
  hits: parseSchema<Schemas['HitPage']>(schemas, 'HitPage'),
  members: parseSchema<Schemas['MemberPage']>(schemas, 'MemberPage'),
  reports: parseSchema<Schemas['ReportPage']>(schemas, 'ReportPage'),
  result: parseSchema<CommandResult>(schemas, 'Result'),
};
export const pageSize = 50;

/** The contract writes "no time set" as the zero instant. */
export const isSet = (value?: string) => !!value && !value.startsWith('0001-01-01');

/**
 * QQ groups served by the bot. Every read and command is authorized by the
 * server against the viewer's current group-scoped grants; a command result
 * reports the action state, and an unknown state means the bot outcome is still
 * being confirmed.
 */
export class GroupsAdmin {
  constructor(private readonly http: Http) {}

  action(group: string, id: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/groups/${segment(group)}/actions/${segment(id)}`, parse.action, { signal });
  }

  actions(group: string, cursor: string, signal?: AbortSignal) {
    return this.list(group, 'actions', parse.actions, cursor, signal);
  }

  archiveSettings(signal?: AbortSignal) {
    return this.http.json(archiveSettingsPath, parse.archiveStatus, { signal });
  }

  blacklist(group: string, cursor: string, signal?: AbortSignal) {
    return this.list(group, 'blacklist', parse.blacklist, cursor, signal);
  }

  command(group: string, body: ManageCommand, key: string) {
    return this.http.json(`/api/v1/groups/${segment(group)}/commands`, parse.result, { method: 'POST', body, key });
  }

  config(group: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/groups/${segment(group)}`, parse.config, { signal });
  }

  governance(group: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/groups/${segment(group)}/governance-policy`, parse.governanceView, { signal });
  }

  async groups(cursor: string, signal?: AbortSignal, search?: string) {
    const page = await this.http.json('/api/v1/groups', parse.groups, {
      query: { cursor: cursor || undefined, limit: pageSize, q: search || undefined },
      signal,
    });
    return { items: page.items, next: page.next_cursor };
  }

  hits(group: string, cursor: string, signal?: AbortSignal) {
    return this.list(group, 'hits', parse.hits, cursor, signal);
  }

  members(group: string, cursor: string, signal?: AbortSignal) {
    return this.list(group, 'members', parse.members, cursor, signal);
  }

  reports(group: string, cursor: string, signal?: AbortSignal) {
    return this.list(group, 'reports', parse.reports, cursor, signal);
  }

  saveArchiveSettings(body: ArchiveSettingsInput, key: string) {
    return this.http.json(archiveSettingsPath, parse.archiveSettings, { method: 'PUT', body, key });
  }

  /** Sends the revision the edit started from; a moved revision fails with conflict. */
  saveConfig(group: string, body: GroupConfigInput, key: string) {
    return this.http.json(`/api/v1/groups/${segment(group)}`, parse.config, { method: 'PUT', body, key });
  }

  saveGovernance(group: string, body: GovernancePolicyInput, key: string) {
    return this.http.json(`/api/v1/groups/${segment(group)}/governance-policy`, parse.governancePolicy, { method: 'PUT', body, key });
  }

  private async list<T>(group: string, collection: string, validate: (value: unknown) => { items: T[]; next_cursor: string }, cursor: string, signal?: AbortSignal) {
    const page = await this.http.json(`/api/v1/groups/${segment(group)}/${collection}`, validate, { query: { cursor: cursor || undefined, limit: pageSize }, signal });
    return { items: page.items, next: page.next_cursor };
  }
}

export function useGroupsAdmin() {
  return new GroupsAdmin(useHttp());
}
