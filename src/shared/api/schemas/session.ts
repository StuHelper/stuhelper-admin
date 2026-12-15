/* Static Valibot schemas aligned with @stuhelper/sdk (session) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime, isUuid } from "../validate";

export const s_AdminModuleHealth: v.GenericSchema = v.object({ "id": v.string(), "state": v.string(), "health": v.string(), "ready": v.boolean() });
export const s_AdminNavigation: v.GenericSchema = v.object({ "all": v.boolean(), "paths": v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(128), v.regex(new RegExp("^/[a-z0-9/-]*$", "u")))), v.maxLength(64), v.check(hasUniqueItems)) });

const optionalOverviewCount = v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)));
export const s_AdminOverview: v.GenericSchema = v.object({
  "school_id": v.optional(v.string()),
  "generated_at": v.pipe(v.string(), v.check(isDateTime)),
  "pending_reviews": optionalOverviewCount,
  "pending_community": optionalOverviewCount,
  "pending_resources": optionalOverviewCount,
  "pending_avatars": optionalOverviewCount,
  "pending_nicknames": optionalOverviewCount,
  "pending_account_deletions": optionalOverviewCount,
  "pending_teacher_homepage_matches": optionalOverviewCount,
  "pending_teacher_homepage_requests": optionalOverviewCount,
  "pending_teacher_homepage_complaints": optionalOverviewCount,
  "pending_student_verifications": optionalOverviewCount,
  "pending_teacher_verifications": optionalOverviewCount,
  "pending_verifications": optionalOverviewCount,
  "pending_feedback": optionalOverviewCount,
  "pending_refunds": optionalOverviewCount,
  "pending_open_apps": optionalOverviewCount,
  "open_guard_cases": optionalOverviewCount,
  "blocked_storage_jobs": optionalOverviewCount,
  "outbox_dead_letters": optionalOverviewCount,
  "oldest_pending_at": v.optional(v.pipe(v.string(), v.check(isDateTime))),
  "guard_tide_mode": v.optional(v.string()),
  "modules": v.optional(v.pipe(v.array(v.lazy(() => s_AdminModuleHealth)), v.maxLength(1000))),
  "degraded_modules": v.pipe(v.array(v.string()), v.maxLength(1000)),
});

export const s_AdminSchoolOption: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(200)) });
export const s_AdminSchoolOptions: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_AdminSchoolOption)), v.maxLength(1000)), "default_school_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)) });
export const s_AdminUserAccountDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "status": v.optional(v.picklist(["active","closed","not_found"])), "active_sessions": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) });
export const s_AdminUserBillingDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "points_balance": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger())), "ivory_minor": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger())), "open_orders_count": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) });
export const s_AdminUserContentDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "review_count": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))), "resource_count": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) });
export const s_AdminUserGuardDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "restricted": v.optional(v.boolean()), "restriction": v.optional(v.string()), "restricted_until": v.optional(v.pipe(v.string(), v.check(isDateTime))), "open_cases": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) });
export const s_AdminUserOverview: v.GenericSchema = v.object({ "principal": v.string(), "school_id": v.optional(v.string()), "generated_at": v.pipe(v.string(), v.check(isDateTime)), "account": v.lazy(() => s_AdminUserAccountDomain), "verification": v.lazy(() => s_AdminUserVerificationDomain), "profile": v.lazy(() => s_AdminUserProfileDomain), "qq_binding": v.lazy(() => s_AdminUserQQBindingDomain), "content": v.lazy(() => s_AdminUserContentDomain), "billing": v.lazy(() => s_AdminUserBillingDomain), "guard": v.lazy(() => s_AdminUserGuardDomain), "degraded_domains": v.pipe(v.array(v.string()), v.maxLength(1000)) });
export const s_AdminUserProfileDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "profile_id": v.optional(v.string()), "nickname": v.optional(v.string()), "avatar_version_id": v.optional(v.string()), "closure_state": v.optional(v.string()), "closure_id": v.optional(v.string()) });
export const s_AdminUserQQBindingDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "bound": v.optional(v.boolean()), "masked_label": v.optional(v.string()) });
export const s_AdminUserVerificationDomain: v.GenericSchema = v.object({ "authorized": v.boolean(), "degraded": v.optional(v.boolean()), "student_active": v.optional(v.boolean()), "teacher_active": v.optional(v.boolean()), "student_schools": v.optional(v.pipe(v.array(v.string()), v.maxLength(1000))), "teacher_schools": v.optional(v.pipe(v.array(v.string()), v.maxLength(1000))) });
export const s_Closure: v.GenericSchema = v.object({ "id": v.pipe(v.string(), v.check(isUuid)), "state": v.picklist(["cooling","cancelled","awaiting_assets","processing","closed"]), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "requested_at": v.pipe(v.string(), v.check(isDateTime)), "cooling_ends_at": v.pipe(v.string(), v.check(isDateTime)), "completed_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "completed_steps": v.pipe(v.array(v.picklist(["assets","sessions","authorizations","content"])), v.maxLength(1000)), "blocker": v.picklist(["","assets_unavailable","assets_pending","sessions_unavailable","authorizations_unavailable","content_unavailable","storage_draining","background_processing"]), "points_policy": v.picklist(["forfeit_all_points_and_pending_deductions"]), "profile_id": v.pipe(v.string(), v.check(isUuid)), "skipped_modules": v.optional(v.pipe(v.array(v.picklist(["billing","open-platform","storage","storage-contribution","reviews","resources","favorites","qq-binding","verification","legal","notifications","community"])), v.maxLength(1000), v.check(hasUniqueItems))), "pending_reasons": v.optional(v.pipe(v.array(v.picklist(["ivory_balance_remaining","refund_in_progress","payment_pending_reconciliation"])), v.maxLength(1000), v.check(hasUniqueItems))) });
export const s_ClosureAuditEvent: v.GenericSchema = v.object({ "id": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "closure_id": v.pipe(v.string(), v.check(isUuid)), "profile_id": v.optional(v.pipe(v.string(), v.check(isUuid))), "action": v.string(), "blocker": v.optional(v.string()), "created_at": v.pipe(v.string(), v.check(isDateTime)) });
export const s_ClosureEventPage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_ClosureAuditEvent)), v.maxLength(100)), "next_cursor": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))) });
export const s_ClosurePage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_Closure)), v.maxLength(100)), "next_cursor": v.optional(v.pipe(v.string(), v.check(isUuid))) });
// Pending consent must not include a profile or other member-only fields.
export const s_ConsentPendingSession: v.GenericSchema = v.strictObject({ "authenticated": v.union([v.literal(true)]), "csrf_token": v.pipe(v.string(), codePointMinLength(43), codePointMaxLength(43)), "expires_at": v.pipe(v.string(), v.check(isDateTime)), "consent_required": v.union([v.literal(true)]) });
export const s_FullSession: v.GenericSchema = v.object({ "authenticated": v.union([v.literal(true)]), "profile": v.lazy(() => s_SessionProfile), "csrf_token": v.pipe(v.string(), codePointMinLength(43), codePointMaxLength(43)), "phone_bound": v.boolean(), "administrator": v.boolean(), "expires_at": v.pipe(v.string(), v.check(isDateTime)), "content_school_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "consent_required": v.union([v.literal(false)]), "event_retry_reader": v.optional(v.boolean()), "event_retry_operator": v.optional(v.boolean()) });
export const s_GroupCardConsent: v.GenericSchema = v.object({ "school": v.boolean(), "grade": v.boolean(), "department": v.boolean(), "name": v.boolean(), "student_id": v.boolean(), "gender": v.boolean(), "nickname": v.boolean() });
export const s_ManualDelivery: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "first_failure": v.pipe(v.string(), v.check(isDateTime)), "attempts": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "last_error_code": v.picklist(["","unavailable","timeout","canceled","input","conflict","forbidden","not_found"]) });
export const s_ManualDeliveryPage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_ManualDelivery)), v.maxLength(100)), "next_cursor": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))) });
export const s_PhoneAdmissionPolicy: v.GenericSchema = v.object({ "effective": v.lazy(() => s_PhoneAdmissionSettings), "deployment_limits": v.lazy(() => s_PhoneAdmissionSettings), "version": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) });
export const s_PhoneAdmissionSettings: v.GenericSchema = v.object({ "reauthenticate_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1800)), "number_interval_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(3600)), "number_hourly": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(60)), "account_hourly": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(120)), "global_hourly": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10000)) });
export const s_Profile: v.GenericSchema = v.object({ "nickname": v.pipe(v.string(), codePointMaxLength(20)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)), "id": v.pipe(v.string(), v.check(isUuid)), "nickname_required": v.boolean(), "bio": v.pipe(v.string(), codePointMaxLength(120)), "avatar_version_id": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))), "visibility": v.lazy(() => s_ProfileVisibility), "group_card_consent": v.lazy(() => s_GroupCardConsent), "avatar_submission_state": v.optional(v.picklist(["pending","rejected","failed"])), "nickname_submission_state": v.optional(v.picklist(["pending","rejected"])) });
export const s_ProfileVisibility: v.GenericSchema = v.object({ "school": v.boolean(), "badge": v.boolean(), "department": v.boolean(), "grade": v.boolean(), "reviews": v.boolean(), "resources": v.boolean() });
export const s_Session: v.GenericSchema = v.union([v.lazy(() => s_FullSession), v.lazy(() => s_ConsentPendingSession)]);
export const s_SessionLifetimePolicy: v.GenericSchema = v.object({ "idle_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(31536000)), "absolute_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(31536000)), "audit_retention_months": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(120)), "version": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) });
export const s_SessionMutationResult: v.GenericSchema = v.object({ "success": v.boolean() });
export const s_SessionPolicy: v.GenericSchema = v.object({ "interval_minutes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(5), v.maxValue(240)), "grace_minutes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(240)), "version": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) });
export const s_SessionProfile: v.GenericSchema = v.object({ "id": v.pipe(v.string(), v.check(isUuid)), "nickname": v.pipe(v.string(), codePointMaxLength(20)), "nickname_required": v.boolean(), "bio": v.pipe(v.string(), codePointMaxLength(120)), "avatar_version_id": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))), "visibility": v.lazy(() => s_ProfileVisibility), "group_card_consent": v.lazy(() => s_GroupCardConsent), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)) });

export const sessionSchemas: Record<string, v.GenericSchema> = {
  "AdminModuleHealth": s_AdminModuleHealth,
  "AdminNavigation": s_AdminNavigation,
  "AdminOverview": s_AdminOverview,
  "AdminSchoolOption": s_AdminSchoolOption,
  "AdminSchoolOptions": s_AdminSchoolOptions,
  "AdminUserAccountDomain": s_AdminUserAccountDomain,
  "AdminUserBillingDomain": s_AdminUserBillingDomain,
  "AdminUserContentDomain": s_AdminUserContentDomain,
  "AdminUserGuardDomain": s_AdminUserGuardDomain,
  "AdminUserOverview": s_AdminUserOverview,
  "AdminUserProfileDomain": s_AdminUserProfileDomain,
  "AdminUserQQBindingDomain": s_AdminUserQQBindingDomain,
  "AdminUserVerificationDomain": s_AdminUserVerificationDomain,
  "Closure": s_Closure,
  "ClosureAuditEvent": s_ClosureAuditEvent,
  "ClosureEventPage": s_ClosureEventPage,
  "ClosurePage": s_ClosurePage,
  "ConsentPendingSession": s_ConsentPendingSession,
  "FullSession": s_FullSession,
  "GroupCardConsent": s_GroupCardConsent,
  "ManualDelivery": s_ManualDelivery,
  "ManualDeliveryPage": s_ManualDeliveryPage,
  "PhoneAdmissionPolicy": s_PhoneAdmissionPolicy,
  "PhoneAdmissionSettings": s_PhoneAdmissionSettings,
  "Profile": s_Profile,
  "ProfileVisibility": s_ProfileVisibility,
  "Session": s_Session,
  "SessionLifetimePolicy": s_SessionLifetimePolicy,
  "SessionMutationResult": s_SessionMutationResult,
  "SessionPolicy": s_SessionPolicy,
  "SessionProfile": s_SessionProfile,
};
