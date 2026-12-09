/* Static Valibot schemas aligned with @stuhelper/sdk (guard) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, isDateTime } from "../validate";

export const s_CaptchaCategory: v.GenericSchema = v.pipe(v.strictObject({ "category": v.lazy(() => s_ReadingCategory), "enabled": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptchaConfiguration: v.GenericSchema = v.pipe(v.strictObject({ "enabled": v.boolean(), "emergency_quota_only": v.boolean(), "scenes": v.pipe(v.array(v.lazy(() => s_CaptchaScene)), v.minLength(3), v.maxLength(3)), "categories": v.pipe(v.array(v.lazy(() => s_CaptchaCategory)), v.minLength(8), v.maxLength(8)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptchaDraft: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "base_revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "updated_at": v.pipe(v.string(), v.check(isDateTime)), "configuration": v.lazy(() => s_CaptchaConfiguration) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptchaPolicyView: v.GenericSchema = v.pipe(v.strictObject({ "active": v.lazy(() => s_CaptchaRevision), "draft": v.optional(v.lazy(() => s_CaptchaDraft)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptchaRevision: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "published_at": v.pipe(v.string(), v.check(isDateTime)), "configuration": v.lazy(() => s_CaptchaConfiguration) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptchaScene: v.GenericSchema = v.pipe(v.strictObject({ "level": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(3)), "scene_id": v.pipe(v.string(), codePointMinLength(0), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9_-]*$", "u"))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptchaUsage: v.GenericSchema = v.pipe(v.strictObject({ "calls": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "remaining": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Disposition: v.GenericSchema = v.picklist(["allow","rate_limit","captcha","suspend"]);
export const s_GuardPolicyDashboard: v.GenericSchema = v.pipe(v.strictObject({ "active": v.pipe(v.strictObject({ "rules": v.lazy(() => s_RulesRevision), "captcha": v.lazy(() => s_CaptchaRevision) }), v.check((val) => Object.keys(val).length <= 1000)), "drafts": v.pipe(v.strictObject({ "rules": v.optional(v.lazy(() => s_RulesDraft)), "captcha": v.optional(v.lazy(() => s_CaptchaDraft)) }), v.check((val) => Object.keys(val).length <= 1000)), "auto_thresholds": v.pipe(v.array(v.lazy(() => s_ThresholdCalculation)), v.maxLength(1000)), "shadow": v.pipe(v.array(v.lazy(() => s_ShadowRuleImpact)), v.maxLength(1000)), "captcha_usage": v.lazy(() => s_CaptchaUsage), "runtime": v.pipe(v.strictObject({ "rules_shadow_only": v.boolean(), "captcha_enabled": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000)), "access": v.pipe(v.strictObject({ "rules_manage": v.boolean(), "captcha_manage": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_LevelCategoryPolicy: v.GenericSchema = v.pipe(v.strictObject({ "level": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(4)), "category": v.lazy(() => s_ReadingCategory), "action": v.lazy(() => s_Disposition) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyAuditEntry: v.GenericSchema = v.pipe(v.strictObject({ "sequence": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "lane": v.lazy(() => s_PolicyLane), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "action": v.picklist(["save_draft","preview","publish","rollback"]), "actor": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "recorded_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyAuditPage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_PolicyAuditEntry)), v.maxLength(100)), "next_before": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyHistoryEntry: v.GenericSchema = v.pipe(v.strictObject({ "lane": v.lazy(() => s_PolicyLane), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "published_at": v.pipe(v.string(), v.check(isDateTime)), "actor": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyHistoryPage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_PolicyHistoryEntry)), v.maxLength(100)), "next_before": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyLane: v.GenericSchema = v.picklist(["rules","captcha"]);
export const s_PolicyPreview: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "draft_revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "base_revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "sample_start": v.pipe(v.string(), v.check(isDateTime)), "sample_end": v.pipe(v.string(), v.check(isDateTime)), "levels": v.pipe(v.array(v.lazy(() => s_PolicyPreviewLevel)), v.minLength(5), v.maxLength(5)), "rules": v.pipe(v.array(v.lazy(() => s_ShadowRuleImpact)), v.maxLength(1000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyPreviewLevel: v.GenericSchema = v.pipe(v.strictObject({ "level": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(4)), "accounts": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingAppeal: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), v.regex(new RegExp("^[A-Za-z0-9_-]{1,128}$", "u"))), "submitted_at": v.pipe(v.string(), v.check(isDateTime)), "message": v.pipe(v.string(), codePointMaxLength(2000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingCase: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), v.regex(new RegExp("^[A-Za-z0-9_-]{1,128}$", "u"))), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "stage": v.picklist(["awaiting_review","appealed","resolved"]), "restriction": v.lazy(() => s_ReadingState), "created_at": v.pipe(v.string(), v.check(isDateTime)), "updated_at": v.pipe(v.string(), v.check(isDateTime)), "allowed_actions": v.pipe(v.array(v.picklist(["lift","uphold","permanent"])), v.maxLength(1000)), "evidence": v.optional(v.pipe(v.array(v.lazy(() => s_ReadingEvidenceSummary)), v.maxLength(1000))), "appeal": v.optional(v.lazy(() => s_ReadingAppeal)), "audit": v.optional(v.pipe(v.array(v.lazy(() => s_ReadingCaseAudit)), v.maxLength(1000))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingCaseAudit: v.GenericSchema = v.pipe(v.strictObject({ "action": v.picklist(["automatic","inspect","list","appeal","lift","uphold","permanent"]), "at": v.pipe(v.string(), v.check(isDateTime)), "actor": v.optional(v.string()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingCasePage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_ReadingCase)), v.maxLength(1000)), "next_cursor": v.optional(v.pipe(v.string(), codePointMaxLength(128))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingCategory: v.GenericSchema = v.picklist(["catalog.list","catalog.detail","teacher.list","teacher.detail","review.read","resource.meta","resource.download","search"]);
export const s_ReadingEvidenceSummary: v.GenericSchema = v.pipe(v.strictObject({ "window": v.pipe(v.string(), v.check(isDateTime)), "signal": v.picklist(["unusual_detail_coverage"]), "coverage": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingState: v.GenericSchema = v.pipe(v.strictObject({ "state": v.picklist(["clear","temporary","permanent"]), "case_id": v.optional(v.pipe(v.string(), v.regex(new RegExp("^[A-Za-z0-9_-]{1,128}$", "u")))), "until": v.optional(v.pipe(v.string(), v.check(isDateTime))), "appeal_path": v.optional(v.string()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RuleCategoryPolicy: v.GenericSchema = v.pipe(v.strictObject({ "rule": v.lazy(() => s_RuleKind), "category": v.lazy(() => s_ReadingCategory), "mode": v.lazy(() => s_RuleMode), "thresholds": v.pipe(v.array(v.lazy(() => s_ThresholdConfig)), v.maxLength(3)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RuleKind: v.GenericSchema = v.picklist(["quota","script","coverage","network","download_bytes","download_repeats","download_connections"]);
export const s_RuleMode: v.GenericSchema = v.picklist(["off","shadow","enforce"]);
export const s_RulesConfiguration: v.GenericSchema = v.pipe(v.strictObject({ "rules": v.pipe(v.array(v.lazy(() => s_RuleCategoryPolicy)), v.minLength(56), v.maxLength(56)), "actions": v.pipe(v.array(v.lazy(() => s_LevelCategoryPolicy)), v.minLength(40), v.maxLength(40)), "tides": v.pipe(v.array(v.lazy(() => s_TidePolicy)), v.minLength(8), v.maxLength(8)), "signals": v.pipe(v.array(v.lazy(() => s_SignalPolicy)), v.minLength(7), v.maxLength(7)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RulesDraft: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "base_revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "updated_at": v.pipe(v.string(), v.check(isDateTime)), "configuration": v.lazy(() => s_RulesConfiguration) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RulesPolicyView: v.GenericSchema = v.pipe(v.strictObject({ "active": v.lazy(() => s_RulesRevision), "draft": v.optional(v.lazy(() => s_RulesDraft)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RulesRevision: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "published_at": v.pipe(v.string(), v.check(isDateTime)), "configuration": v.lazy(() => s_RulesConfiguration) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ShadowRuleImpact: v.GenericSchema = v.pipe(v.strictObject({ "key": v.lazy(() => s_ThresholdKey), "shadow_hits": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "affected_accounts": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "affected_requests": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SignalPolicy: v.GenericSchema = v.pipe(v.strictObject({ "rule": v.lazy(() => s_RuleKind), "weight": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(100)), "decay_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(86400)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ThresholdCalculation: v.GenericSchema = v.pipe(v.strictObject({ "key": v.lazy(() => s_ThresholdKey), "tide": v.boolean(), "method": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "sample_start_at": v.pipe(v.string(), v.check(isDateTime)), "sample_end_at": v.pipe(v.string(), v.check(isDateTime)), "calculated_at": v.pipe(v.string(), v.check(isDateTime)), "sample_count": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "quantile_value": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))), "value": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "status": v.picklist(["calculated","insufficient_samples"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ThresholdConfig: v.GenericSchema = v.pipe(v.strictObject({ "window_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(86400)), "source": v.lazy(() => s_ThresholdSource), "manual_value": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1000000000000000))), "auto_min": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1000000000000000)), "auto_max": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1000000000000000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ThresholdKey: v.GenericSchema = v.pipe(v.strictObject({ "category": v.lazy(() => s_ReadingCategory), "rule": v.lazy(() => s_RuleKind), "window_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(86400)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ThresholdSource: v.GenericSchema = v.picklist(["automatic","manual"]);
export const s_TideMode: v.GenericSchema = v.picklist(["normal","enrollment","exams"]);
export const s_TidePolicy: v.GenericSchema = v.pipe(v.strictObject({ "category": v.lazy(() => s_ReadingCategory), "mode": v.lazy(() => s_TideMode), "multiplier": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10)), "start_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "end_at": v.optional(v.pipe(v.string(), v.check(isDateTime))) }), v.check((val) => Object.keys(val).length <= 1000));

export const guardSchemas: Record<string, v.GenericSchema> = {
  "CaptchaCategory": s_CaptchaCategory,
  "CaptchaConfiguration": s_CaptchaConfiguration,
  "CaptchaDraft": s_CaptchaDraft,
  "CaptchaPolicyView": s_CaptchaPolicyView,
  "CaptchaRevision": s_CaptchaRevision,
  "CaptchaScene": s_CaptchaScene,
  "CaptchaUsage": s_CaptchaUsage,
  "Disposition": s_Disposition,
  "GuardPolicyDashboard": s_GuardPolicyDashboard,
  "LevelCategoryPolicy": s_LevelCategoryPolicy,
  "PolicyAuditEntry": s_PolicyAuditEntry,
  "PolicyAuditPage": s_PolicyAuditPage,
  "PolicyHistoryEntry": s_PolicyHistoryEntry,
  "PolicyHistoryPage": s_PolicyHistoryPage,
  "PolicyLane": s_PolicyLane,
  "PolicyPreview": s_PolicyPreview,
  "PolicyPreviewLevel": s_PolicyPreviewLevel,
  "ReadingAppeal": s_ReadingAppeal,
  "ReadingCase": s_ReadingCase,
  "ReadingCaseAudit": s_ReadingCaseAudit,
  "ReadingCasePage": s_ReadingCasePage,
  "ReadingCategory": s_ReadingCategory,
  "ReadingEvidenceSummary": s_ReadingEvidenceSummary,
  "ReadingState": s_ReadingState,
  "RuleCategoryPolicy": s_RuleCategoryPolicy,
  "RuleKind": s_RuleKind,
  "RuleMode": s_RuleMode,
  "RulesConfiguration": s_RulesConfiguration,
  "RulesDraft": s_RulesDraft,
  "RulesPolicyView": s_RulesPolicyView,
  "RulesRevision": s_RulesRevision,
  "ShadowRuleImpact": s_ShadowRuleImpact,
  "SignalPolicy": s_SignalPolicy,
  "ThresholdCalculation": s_ThresholdCalculation,
  "ThresholdConfig": s_ThresholdConfig,
  "ThresholdKey": s_ThresholdKey,
  "ThresholdSource": s_ThresholdSource,
  "TideMode": s_TideMode,
  "TidePolicy": s_TidePolicy,
};
