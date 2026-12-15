/* Static Valibot schemas aligned with @stuhelper/sdk (information-query) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime } from "../validate";

export const s_Audit: v.GenericSchema = v.object({ "id": v.string(), "actor": v.string(), "request_id": v.string(), "purpose": v.optional(v.picklist(["support","moderation","investigation","compliance","batch_preview"])), "scope": v.lazy(() => s_Scope), "channel": v.picklist(["admin","bot_private","bot_group","unknown"]), "target_group": v.string(), "action": v.picklist(["query","query.rejected","audit.query","audit.rejected","provider.query","batch.preview","users.search","settings.update","unknown"]), "result": v.picklist(["success","denied","invalid_request","unauthenticated","unavailable","unknown"]), "count": v.pipe(v.number(), v.finite(), v.safeInteger()), "lead_kind": v.optional(v.picklist(["name","student_id","staff_id","qq","account"])), "lead_digest": v.optional(v.pipe(v.string(), v.regex(new RegExp("^[0-9a-f]{64}$", "u")))), "targets": v.pipe(v.array(v.string()), v.maxLength(1000)), "fields": v.pipe(v.array(v.picklist(["identity","document","material","refund_payee"])), v.maxLength(1000)), "basis": v.pipe(v.array(v.string()), v.maxLength(1000)), "created_at": v.pipe(v.string(), v.check(isDateTime)), "ticket_reference": v.optional(v.lazy(() => s_TicketReference)), "reason": v.optional(v.lazy(() => s_ErrorReason)), "revision": v.optional(v.pipe(v.string(), v.regex(new RegExp("^(0|[1-9][0-9]{0,18})$", "u")))) });
export const s_AuditPage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_Audit)), v.maxLength(1000)), "next_cursor": v.string() });
export const s_BatchPreviewEntry: v.GenericSchema = v.object({ "index": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(19)), "value": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "candidates": v.pipe(v.array(v.lazy(() => s_CandidatePreview)), v.maxLength(5)), "has_more_candidates": v.boolean() });
export const s_BatchPreviewResult: v.GenericSchema = v.object({ "entries": v.pipe(v.array(v.lazy(() => s_BatchPreviewEntry)), v.maxLength(20)), "unavailable_domains": v.pipe(v.array(v.string()), v.maxLength(1000)), "truncated": v.boolean() });
export const s_Candidate: v.GenericSchema = v.object({ "account": v.string(), "source": v.string(), "current": v.boolean(), "changed_at": v.pipe(v.string(), v.check(isDateTime)), "scope": v.lazy(() => s_Scope), "label": v.pipe(v.array(v.lazy(() => s_Field)), v.maxLength(1000)) });
export const s_CandidateGroup: v.GenericSchema = v.object({ "candidate": v.lazy(() => s_Candidate), "items": v.pipe(v.array(v.lazy(() => s_Record)), v.maxLength(1000)), "has_more": v.boolean() });
export const s_CandidatePreview: v.GenericSchema = v.object({ "candidate": v.lazy(() => s_Candidate), "domain_counts": v.pipe(v.array(v.lazy(() => s_DomainSummary)), v.maxLength(1000)) });
export const s_Capabilities: v.GenericSchema = v.object({ "scope": v.lazy(() => s_Scope), "allowed_domains": v.pipe(v.array(v.picklist(["profiles","verification","catalog","reviews","resources","billing","groups"])), v.maxLength(1000), v.check(hasUniqueItems)), "allowed_fields_by_domain": v.pipe(v.record(v.string(), v.pipe(v.array(v.picklist(["identity","document","material","refund_payee"])), v.maxLength(1000), v.check(hasUniqueItems))), v.check((val) => Object.keys(val).length <= 1000)), "available_domains": v.pipe(v.array(v.picklist(["profiles","verification","catalog","reviews","resources","billing","groups"])), v.maxLength(1000), v.check(hasUniqueItems)), "available_kinds": v.pipe(v.array(v.picklist(["name","student_id","qq","account","staff_id"])), v.maxLength(1000), v.check(hasUniqueItems)), "audit_readable": v.boolean(), "bot_enabled": v.boolean() });
export const s_DomainSummary: v.GenericSchema = v.object({ "domain": v.picklist(["profiles","verification","catalog","reviews","resources","billing","groups"]), "count": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(20)), "current_count": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(20)), "has_more": v.boolean() });
export const s_ErrorReason: v.GenericSchema = v.picklist(["invalid_parameter","invalid_scope","school_required","invalid_account_key","cursor_mismatch","candidate_changed","payload_too_large","bot_disabled","bot_forbidden","channel_forbidden","domain_forbidden","field_forbidden","audit_forbidden","unauthenticated","auth_unavailable","resolver_unavailable","provider_unavailable","audit_unavailable","catalog_self_only","group_sensitive_forbidden","group_scope_forbidden","group_unavailable","invalid_lead","bot_not_configured"]);
export const s_Field: v.GenericSchema = v.object({ "name": v.string(), "category": v.picklist(["business","identity","document","material","refund_payee"]), "value": v.string(), "masked": v.boolean() });
export const s_AuthorizedBotGroup: v.GenericSchema = v.object({ "policy_revision": v.optional(v.pipe(v.string(), v.regex(/^(0|[1-9][0-9]{0,18})$/u))), "authorization_mode": v.optional(v.picklist(["individual","group"])), "platform": v.picklist(["official","onebot"]), "group_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(/^[A-Za-z0-9_-]+$/u)), "school": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(/^(\*|[A-Za-z0-9._-]+)$/u)), "label": v.optional(v.pipe(v.string(), codePointMaxLength(100))) });
export const s_InformationQuerySettings: v.GenericSchema = v.object({ "revision": v.pipe(v.string(), v.regex(new RegExp("^(0|[1-9][0-9]{0,18})$", "u"))), "bot_enabled": v.boolean(), "retention_months": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(12), v.maxValue(120)), "prune_paused": v.boolean(), "bot_configured": v.boolean(), "authorized_groups": v.pipe(v.array(v.lazy(() => s_AuthorizedBotGroup)), v.maxLength(100)) });
export const s_Record: v.GenericSchema = v.object({ "id": v.string(), "subject": v.string(), "scope": v.lazy(() => s_Scope), "source": v.string(), "current": v.boolean(), "changed_at": v.pipe(v.string(), v.check(isDateTime)), "fields": v.pipe(v.array(v.lazy(() => s_Field)), v.maxLength(1000)) });
export const s_Result: v.GenericSchema = v.object({ "next_cursor": v.string(), "unavailable_domains": v.pipe(v.array(v.string()), v.maxLength(1000)), "groups": v.pipe(v.array(v.lazy(() => s_CandidateGroup)), v.maxLength(50)) });
export const s_Scope: v.GenericSchema = v.object({ "school": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "group": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "module": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)) });
export const s_TicketReference: v.GenericSchema = v.pipe(v.string(), codePointMaxLength(36), v.regex(new RegExp("^[A-Z][A-Z0-9]{1,15}-[1-9][0-9]{0,18}$", "u")));
export const s_UserMatch: v.GenericSchema = v.object({ "account": v.pipe(v.string(), codePointMaxLength(2048)), "nickname": v.pipe(v.string(), codePointMaxLength(256)), "short_id": v.pipe(v.string(), codePointMaxLength(256)), "school": v.optional(v.pipe(v.string(), codePointMaxLength(256))), "verification_status": v.optional(v.pipe(v.string(), codePointMaxLength(64))), "phone": v.optional(v.pipe(v.string(), codePointMaxLength(256))), "email": v.optional(v.pipe(v.string(), codePointMaxLength(256))), "qq": v.optional(v.pipe(v.string(), codePointMaxLength(256))), "phone_bound": v.optional(v.boolean()), "email_bound": v.optional(v.boolean()), "qq_bound": v.optional(v.boolean()) });
export const s_UserSearchResult: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_UserMatch)), v.maxLength(50)), "has_more": v.boolean() });

export const information_querySchemas: Record<string, v.GenericSchema> = {
  "Audit": s_Audit,
  "AuditPage": s_AuditPage,
  "AuthorizedBotGroup": s_AuthorizedBotGroup,
  "BatchPreviewEntry": s_BatchPreviewEntry,
  "BatchPreviewResult": s_BatchPreviewResult,
  "Candidate": s_Candidate,
  "CandidateGroup": s_CandidateGroup,
  "CandidatePreview": s_CandidatePreview,
  "Capabilities": s_Capabilities,
  "DomainSummary": s_DomainSummary,
  "ErrorReason": s_ErrorReason,
  "Field": s_Field,
  "InformationQuerySettings": s_InformationQuerySettings,
  "Record": s_Record,
  "Result": s_Result,
  "Scope": s_Scope,
  "TicketReference": s_TicketReference,
  "UserMatch": s_UserMatch,
  "UserSearchResult": s_UserSearchResult,
};
