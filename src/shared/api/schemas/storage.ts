/* Static Valibot schemas aligned with @stuhelper/sdk (storage) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems } from "../validate";

export const s_AdmissionInstance: v.GenericSchema = v.pipe(v.strictObject({ "id": v.string(), "adapter": v.string(), "state": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdmissionInstancePage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_AdmissionInstance)), v.maxLength(100)), "next_cursor": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdmissionOwner: v.GenericSchema = v.pipe(v.strictObject({ "owner_domain": v.pipe(v.string(), v.regex(new RegExp("^owner:[0-9a-f]{64}$", "u"))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ContributionAdmissionMembership: v.GenericSchema = v.pipe(v.strictObject({ "owner_domain": v.pipe(v.string(), v.regex(new RegExp("^owner:[0-9a-f]{64}$", "u"))), "role_ids": v.pipe(v.array(v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u")))), v.maxLength(20), v.check(hasUniqueItems)), "group_ids": v.pipe(v.array(v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u")))), v.maxLength(20), v.check(hasUniqueItems)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ContributionAdmissionNamedSubject: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u"))), "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ContributionAdmissionPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "rules": v.pipe(v.array(v.lazy(() => s_ContributionAdmissionRule)), v.maxLength(100), v.check(hasUniqueItems)), "memberships": v.pipe(v.array(v.lazy(() => s_ContributionAdmissionMembership)), v.maxLength(100), v.check(hasUniqueItems)), "subject_catalog": v.optional(v.lazy(() => s_ContributionAdmissionSubjectCatalog)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ContributionAdmissionRule: v.GenericSchema = v.pipe(v.strictObject({ "subject_kind": v.picklist(["contributor","role","group"]), "subject_id": v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u"))), "levels": v.pipe(v.array(v.picklist(["public","quarantine","restricted"])), v.maxLength(32), v.check(hasUniqueItems)), "instance_id": v.optional(v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u")))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ContributionAdmissionSubjectCatalog: v.GenericSchema = v.pipe(v.strictObject({ "roles": v.pipe(v.array(v.lazy(() => s_ContributionAdmissionNamedSubject)), v.maxLength(100), v.check(hasUniqueItems)), "groups": v.pipe(v.array(v.lazy(() => s_ContributionAdmissionNamedSubject)), v.maxLength(100), v.check(hasUniqueItems)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CustodyTermPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "max_term_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(3600), v.maxValue(31622400)), "hard_max_term_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(3600), v.maxValue(31622400)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RestrictedIntakePolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "paused": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RestrictedIntakeStatus: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "paused": v.boolean(), "deployment_enabled": v.boolean(), "control_ready": v.boolean(), "can_manage": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TransferPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "account_transfers": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(2147483647)), "account_bytes_per_second": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TransferPolicyLimits: v.GenericSchema = v.pipe(v.strictObject({ "account_transfers": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(2147483647)), "account_bytes_per_second": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)), "minimum_bytes_per_second_per_slot": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TransferPolicyStatus: v.GenericSchema = v.pipe(v.strictObject({ "policy": v.lazy(() => s_TransferPolicy), "limits": v.lazy(() => s_TransferPolicyLimits) }), v.check((val) => Object.keys(val).length <= 1000));

export const storageSchemas: Record<string, v.GenericSchema> = {
  "AdmissionInstance": s_AdmissionInstance,
  "AdmissionInstancePage": s_AdmissionInstancePage,
  "AdmissionOwner": s_AdmissionOwner,
  "ContributionAdmissionMembership": s_ContributionAdmissionMembership,
  "ContributionAdmissionNamedSubject": s_ContributionAdmissionNamedSubject,
  "ContributionAdmissionPolicy": s_ContributionAdmissionPolicy,
  "ContributionAdmissionRule": s_ContributionAdmissionRule,
  "ContributionAdmissionSubjectCatalog": s_ContributionAdmissionSubjectCatalog,
  "CustodyTermPolicy": s_CustodyTermPolicy,
  "RestrictedIntakePolicy": s_RestrictedIntakePolicy,
  "RestrictedIntakeStatus": s_RestrictedIntakeStatus,
  "TransferPolicy": s_TransferPolicy,
  "TransferPolicyLimits": s_TransferPolicyLimits,
  "TransferPolicyStatus": s_TransferPolicyStatus,
};
