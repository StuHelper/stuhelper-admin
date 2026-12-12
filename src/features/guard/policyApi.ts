import type { components } from '@stuhelper/sdk/generated/guard';
import type { Http } from '#/shared/api/http';

import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { guardSchemas } from '#/shared/api/schemas/guard';

type Schemas = components['schemas'];
export type Dashboard = Schemas['GuardPolicyDashboard'];
export type RulesConfiguration = Schemas['RulesConfiguration'];
export type CaptchaConfiguration = Schemas['CaptchaConfiguration'];
export type Category = Schemas['ReadingCategory'];
export type PolicyPreview = Schemas['PolicyPreview'];
export type PolicyLane = Schemas['PolicyLane'];
export type PolicyHistoryEntry = Schemas['PolicyHistoryEntry'];
export type PolicyAuditEntry = Schemas['PolicyAuditEntry'];
export type RuleImpact = Schemas['ShadowRuleImpact'];
export type PreviewRequest = Schemas['PreviewPolicyDraftRequest'];
export type PublishRequest = Schemas['PublishPolicyDraftRequest'];
export type RollbackRequest = Schemas['RollbackPolicyRequest'];

export type DraftRequest<Configuration> = Omit<Schemas['SaveRulesDraftRequest'], 'configuration'> & { configuration: Configuration };
export interface LaneView<Configuration> {
  active: Omit<Schemas['RulesRevision'], 'configuration'> & { configuration: Configuration };
  draft?: Omit<Schemas['RulesDraft'], 'configuration'> & { configuration: Configuration };
}

const endpoint = '/api/v1/guard/admin/policy';
const schemas = guardSchemas;
const parseDashboard = parseSchema<Dashboard>(schemas, 'GuardPolicyDashboard');
const parseRules = parseSchema<Schemas['RulesPolicyView']>(schemas, 'RulesPolicyView');
const parseCaptcha = parseSchema<Schemas['CaptchaPolicyView']>(schemas, 'CaptchaPolicyView');
const parsePreview = parseSchema<PolicyPreview>(schemas, 'PolicyPreview');
const parseHistory = parseSchema<Schemas['PolicyHistoryPage']>(schemas, 'PolicyHistoryPage');
const parseAudit = parseSchema<Schemas['PolicyAuditPage']>(schemas, 'PolicyAuditPage');

type Write<Body, Receipt> = (body: Body, key: string) => Promise<Receipt>;
export interface LaneApi<Configuration> {
  get: (signal: AbortSignal) => Promise<LaneView<Configuration>>;
  save: Write<DraftRequest<Configuration>, LaneView<Configuration>>;
  preview: Write<PreviewRequest, PolicyPreview>;
  publish: Write<PublishRequest, LaneView<Configuration>>;
  rollback: Write<RollbackRequest, LaneView<Configuration>>;
}

function laneApi<Configuration>(http: Http, lane: PolicyLane, parse: (value: unknown) => LaneView<Configuration>): LaneApi<Configuration> {
  const path = `${endpoint}/${lane}`;
  return {
    get: (signal) => http.json(path, parse, { signal }),
    save: (body, key) => http.json(`${path}/draft`, parse, { method: 'PUT', body, key }),
    preview: (body, key) => http.json(`${path}/preview`, parsePreview, { method: 'POST', body, key }),
    publish: (body, key) => http.json(`${path}/publish`, parse, { method: 'POST', body, key }),
    rollback: (body, key) => http.json(`${path}/rollback`, parse, { method: 'POST', body, key }),
  };
}

export function useGuardPolicyApi() {
  const http = useHttp();
  return {
    dashboard: (signal: AbortSignal) => http.json(endpoint, parseDashboard, { signal }),
    rules: laneApi<RulesConfiguration>(http, 'rules', parseRules),
    captcha: laneApi<CaptchaConfiguration>(http, 'captcha', parseCaptcha),
    history: (lane: PolicyLane, before: string, signal: AbortSignal) =>
      http.json(`${endpoint}/history`, parseHistory, { query: { lane, before }, signal }),
    audit: (lane: PolicyLane, before: string, signal: AbortSignal) =>
      http.json(`${endpoint}/audit`, parseAudit, { query: { lane, before }, signal }),
  };
}
