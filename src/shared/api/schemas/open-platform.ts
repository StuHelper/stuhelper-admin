/* Static Valibot schemas aligned with @stuhelper/sdk (open-platform) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime } from "../validate";

export const s_AdminApplication: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMaxLength(64)), "owner": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(2048)), "name": v.pipe(v.string(), codePointMaxLength(80)), "purpose": v.pipe(v.string(), codePointMaxLength(1000)), "redirect_uris": v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(2048))), v.maxLength(10)), "requested_scopes": v.pipe(v.array(v.lazy(() => s_Scope)), v.maxLength(8)), "approved_scopes": v.pipe(v.array(v.lazy(() => s_Scope)), v.maxLength(8)), "client_type": v.lazy(() => s_ClientType), "state": v.picklist(["pending","changes_requested","active","suspended"]), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "credential_revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "policy": v.lazy(() => s_Policy), "active_grants": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "reviewed_by": v.optional(v.pipe(v.string(), codePointMaxLength(2048))), "reviewed_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "created_at": v.pipe(v.string(), v.check(isDateTime)), "updated_at": v.pipe(v.string(), v.check(isDateTime)) });
export const s_AdminApplications: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_AdminApplication)), v.maxLength(100)), "next": v.optional(v.pipe(v.string(), codePointMaxLength(128))) });
export const s_Application: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMaxLength(64)), "name": v.pipe(v.string(), codePointMaxLength(80)), "purpose": v.pipe(v.string(), codePointMaxLength(1000)), "redirect_uris": v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(2048))), v.minLength(1), v.maxLength(10), v.check(hasUniqueItems)), "requested_scopes": v.pipe(v.array(v.lazy(() => s_Scope)), v.minLength(1), v.maxLength(8), v.check(hasUniqueItems)), "approved_scopes": v.pipe(v.array(v.lazy(() => s_Scope)), v.maxLength(8), v.check(hasUniqueItems)), "client_type": v.lazy(() => s_ClientType), "state": v.picklist(["pending","changes_requested","active","suspended"]), "note": v.pipe(v.string(), codePointMaxLength(1000)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "credential_revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "policy": v.lazy(() => s_Policy), "quota_used": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))), "archived_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "created_at": v.pipe(v.string(), v.check(isDateTime)) });
export const s_ClientType: v.GenericSchema = v.picklist(["public","confidential"]);
export const s_OverdueNoticeApplication: v.GenericSchema = v.object({ "app_id": v.pipe(v.string(), codePointMaxLength(64)), "app_name": v.pipe(v.string(), codePointMaxLength(80)), "owner": v.pipe(v.string(), codePointMaxLength(2048)), "state": v.picklist(["pending","changes_requested","active","suspended"]), "overdue_notices": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "oldest_notice_at": v.pipe(v.string(), v.check(isDateTime)) });
export const s_OverdueNoticeApplications: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_OverdueNoticeApplication)), v.maxLength(100)), "next": v.optional(v.pipe(v.string(), codePointMaxLength(128))) });
export const s_Policy: v.GenericSchema = v.object({ "grant_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(31536000)), "token_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(3600)), "daily_quota": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(1000000)) });
export const s_Scope: v.GenericSchema = v.picklist(["student_status","schools","qq_binding_status","qq_binding_details","profile","schedule","catalog","public_reviews"]);

export const open_platformSchemas: Record<string, v.GenericSchema> = {
  "AdminApplication": s_AdminApplication,
  "AdminApplications": s_AdminApplications,
  "Application": s_Application,
  "ClientType": s_ClientType,
  "OverdueNoticeApplication": s_OverdueNoticeApplication,
  "OverdueNoticeApplications": s_OverdueNoticeApplications,
  "Policy": s_Policy,
  "Scope": s_Scope,
};
