/* Static Valibot schemas aligned with @stuhelper/sdk (platform-admin) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime } from "../validate";

export const s_AdminAudit: v.GenericSchema = v.pipe(v.strictObject({ "id": v.string(), "source": v.string(), "actor": v.string(), "action": v.string(), "target": v.string(), "scope": v.lazy(() => s_AdminScope), "result": v.string(), "created_at": v.pipe(v.string(), v.check(isDateTime)), "role_id": v.optional(v.string()), "revision": v.optional(v.string()), "actor_label": v.optional(v.pipe(v.string(), codePointMaxLength(128))), "target_label": v.optional(v.pipe(v.string(), codePointMaxLength(128))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminAuditPage: v.GenericSchema = v.pipe(v.strictObject({ "source": v.picklist(["platform"]), "items": v.pipe(v.array(v.lazy(() => s_AdminAudit)), v.maxLength(100)), "next_cursor": v.string(), "partial": v.boolean(), "missing_modules": v.pipe(v.array(v.string()), v.maxLength(16)), "queried_modules": v.pipe(v.array(v.string()), v.maxLength(16)), "missing_reasons": v.optional(v.pipe(v.record(v.string(), v.lazy(() => s_AdminMissingReason)), v.check((val) => Object.keys(val).length <= 1000))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminEffective: v.GenericSchema = v.pipe(v.strictObject({ "subject": v.string(), "revision": v.pipe(v.string(), v.regex(new RegExp("^[0-9]+$", "u"))), "grants": v.pipe(v.array(v.lazy(() => s_AdminEffectiveGrant)), v.maxLength(1000)), "can_grant": v.boolean(), "authorization_mode": v.picklist(["platform_admin_all","explicit_grants"]), "grant_scopes": v.pipe(v.array(v.lazy(() => s_AdminScope)), v.maxLength(1000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminEffectiveGrant: v.GenericSchema = v.pipe(v.strictObject({ "role": v.lazy(() => s_AdminRole), "scope": v.lazy(() => s_AdminScope), "can_revoke": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminMissingReason: v.GenericSchema = v.picklist(["snapshot_expired","unconfigured","timeout","unavailable"]);
export const s_AdminRevision: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminRole: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(new RegExp("^[a-z][a-z0-9._-]*$", "u"))), "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "label_key": v.optional(v.pipe(v.string(), codePointMaxLength(128))), "capabilities": v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(new RegExp("^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9_-]*)+$", "u")))), v.minLength(1), v.maxLength(64), v.check(hasUniqueItems)), "created_at": v.optional(v.pipe(v.string(), v.check(isDateTime))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminRolePage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_AdminRole)), v.maxLength(100)), "next_cursor": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminScope: v.GenericSchema = v.pipe(v.strictObject({ "school": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "group": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "module": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OpsAlertPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "cooldown_seconds": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(86400))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OpsAlertPolicyReceipt: v.GenericSchema = v.pipe(v.strictObject({ "executor": v.string(), "applied_revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "reported_at": v.optional(v.pipe(v.string(), v.check(isDateTime))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OpsAlertPolicyStatus: v.GenericSchema = v.pipe(v.strictObject({ "policy": v.lazy(() => s_OpsAlertPolicy), "executors": v.pipe(v.array(v.lazy(() => s_OpsAlertPolicyReceipt)), v.maxLength(1000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OpsAlertPolicyWrite: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "cooldown_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(86400)) }), v.check((val) => Object.keys(val).length <= 1000));

export const platform_adminSchemas: Record<string, v.GenericSchema> = {
  "AdminAudit": s_AdminAudit,
  "AdminAuditPage": s_AdminAuditPage,
  "AdminEffective": s_AdminEffective,
  "AdminEffectiveGrant": s_AdminEffectiveGrant,
  "AdminMissingReason": s_AdminMissingReason,
  "AdminRevision": s_AdminRevision,
  "AdminRole": s_AdminRole,
  "AdminRolePage": s_AdminRolePage,
  "AdminScope": s_AdminScope,
  "OpsAlertPolicy": s_OpsAlertPolicy,
  "OpsAlertPolicyReceipt": s_OpsAlertPolicyReceipt,
  "OpsAlertPolicyStatus": s_OpsAlertPolicyStatus,
  "OpsAlertPolicyWrite": s_OpsAlertPolicyWrite,
};
