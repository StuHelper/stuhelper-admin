/* Static Valibot schemas aligned with @stuhelper/sdk (verification) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime, isUri } from "../validate";

export const s_AdminOverview: v.GenericSchema = v.pipe(v.strictObject({ "pending_student_applications": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "pending_teacher_applications": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "pending_removal_requests": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "pending_suggestions": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "abnormal_jobs": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Application: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "school_id": v.string(), "method": v.lazy(() => s_Method), "stage": v.lazy(() => s_Stage), "kind": v.picklist(["student","alumni","newcomer","unknown","teacher"]), "state": v.picklist(["in_progress","pending_review","supplement_required","approved","rejected","expired","cancelled","deleted"]), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "created_at": v.pipe(v.string(), v.check(isDateTime)), "updated_at": v.pipe(v.string(), v.check(isDateTime)), "expires_at": v.pipe(v.string(), v.check(isDateTime)), "credential_id": v.string(), "result_code": v.string(), "review_note": v.optional(v.string()), "material_type": v.optional(v.pipe(v.string(), codePointMaxLength(64))), "material_count": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(5))), "school_challenge": v.optional(v.lazy(() => s_SchoolChallenge)), "qualification_expires_at": v.optional(v.nullable(v.pipe(v.string(), v.check(isDateTime)))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AttemptLimits: v.GenericSchema = v.pipe(v.strictObject({ "account_attempts_per_hour": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1000)), "account_attempts_per_day": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10000)), "ip_attempts_per_hour": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AttemptPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "limits": v.lazy(() => s_AttemptLimits), "deployment_ceiling": v.lazy(() => s_AttemptLimits) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AttemptPolicyInput: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "limits": v.lazy(() => s_AttemptLimits) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CaptureSession: v.GenericSchema = v.pipe(v.looseObject({ "token": v.string(), "expires_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CreateApplication: v.GenericSchema = v.pipe(v.strictObject({ "school_id": v.pipe(v.string(), codePointMaxLength(64)), "method": v.lazy(() => s_Method), "stage": v.optional(v.lazy(() => s_Stage)), "kind": v.lazy(() => s_Kind), "notice_version": v.pipe(v.string(), codePointMaxLength(64)), "consent": v.union([v.literal(true)]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Credential: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "school_id": v.string(), "method": v.lazy(() => s_Method), "stage": v.lazy(() => s_Stage), "kind": v.lazy(() => s_Kind), "state": v.picklist(["active","revoked","expired","deleted"]), "student_display": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "verified_at": v.pipe(v.string(), v.check(isDateTime)), "expires_at": v.nullable(v.pipe(v.string(), v.check(isDateTime))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CredentialActionInput: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_DecisionInput: v.GenericSchema = v.pipe(v.strictObject({ "approve": v.boolean(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_DocumentType: v.GenericSchema = v.picklist(["cn_resident_id_card"]);
export const s_EmailChallenge: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "application_id": v.string(), "expires_at": v.pipe(v.string(), v.check(isDateTime)), "resend_available_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "remaining_attempts": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(5))), "state": v.picklist(["queued","waiting","delivered","used","failed"]), "masked_email": v.string(), "target_address": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_EmailInput: v.GenericSchema = v.pipe(v.strictObject({ "student_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "email_transfer_consent": v.optional(v.lazy(() => s_EmailTransferConsentInput)), "locale": v.optional(v.picklist(["zh-CN","en-US","fr-FR","ru-RU","ja-JP","ko-KR","es-ES","ar-EG"])) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_EmailTransferConsentInput: v.GenericSchema = v.pipe(v.strictObject({ "document_id": v.picklist(["email-transfer"]), "version": v.pipe(v.string(), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "accepted": v.union([v.literal(true)]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_EmailTransferConsentStatus: v.GenericSchema = v.pipe(v.looseObject({ "document": v.lazy(() => s_EmailTransferDocument), "accepted": v.boolean(), "accepted_at": v.optional(v.pipe(v.string(), v.check(isDateTime))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_EmailTransferDocument: v.GenericSchema = v.pipe(v.looseObject({ "document_id": v.picklist(["email-transfer"]), "version": v.string(), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "url": v.pipe(v.string(), v.check(isUri)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_EmailTransferWithdrawal: v.GenericSchema = v.pipe(v.looseObject({ "withdrawn": v.union([v.literal(true)]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_FaceIDLimits: v.GenericSchema = v.pipe(v.strictObject({ "attempts_per_hour": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10000)), "attempts_per_day": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_FaceIDPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "limits": v.lazy(() => s_FaceIDLimits), "deployment_ceiling": v.lazy(() => s_FaceIDLimits) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_FaceIDPolicyInput: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "limits": v.lazy(() => s_FaceIDLimits) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_IdentityInput: v.GenericSchema = v.pipe(v.strictObject({ "student_id": v.optional(v.pipe(v.string(), codePointMaxLength(64))), "name": v.pipe(v.string(), codePointMinLength(2), codePointMaxLength(100)), "document_number": v.pipe(v.string(), codePointMinLength(3), codePointMaxLength(32)), "password": v.optional(v.pipe(v.string(), codePointMaxLength(0))), "school_id": v.optional(v.pipe(v.string(), codePointMaxLength(64))), "notice_version": v.optional(v.pipe(v.string(), codePointMaxLength(64))), "consent": v.union([v.literal(true)]), "market_consent": v.optional(v.lazy(() => s_MarketConsentInput)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_IdentityMasked: v.GenericSchema = v.pipe(v.strictObject({ "name": v.pipe(v.string(), codePointMinLength(2), codePointMaxLength(100)), "document_type": v.lazy(() => s_DocumentType), "document_number": v.pipe(v.string(), codePointMinLength(3), codePointMaxLength(32)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Job: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "school_id": v.string(), "kind": v.picklist(["mail"]), "state": v.picklist(["pending","running","failed"]), "attempts": v.pipe(v.number(), v.finite(), v.safeInteger()), "code": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Kind: v.GenericSchema = v.picklist(["student","alumni","newcomer","unknown"]);
export const s_ManualInput: v.GenericSchema = v.pipe(v.strictObject({ "student_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "department": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "email": v.pipe(v.string(), codePointMaxLength(254)), "material_type": v.pipe(v.string(), codePointMaxLength(64)), "material_ids": v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(5), v.check(hasUniqueItems)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_MarketConsentInput: v.GenericSchema = v.pipe(v.strictObject({ "accepted": v.union([v.literal(true)]), "version": v.string(), "locale": v.string(), "digest": v.pipe(v.string(), v.regex(new RegExp("^[0-9a-f]{64}$", "u"))), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_MarketConsentNotice: v.GenericSchema = v.pipe(v.strictObject({ "available": v.boolean(), "text": v.string(), "locale": v.string(), "version": v.string(), "digest": v.string(), "state": v.lazy(() => s_MarketConsentState) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_MarketConsentState: v.GenericSchema = v.pipe(v.strictObject({ "active": v.boolean(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "consented_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "withdrawn_at": v.optional(v.pipe(v.string(), v.check(isDateTime))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_MarketPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "paused": v.boolean(), "available": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_MarketPolicyInput: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "paused": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Material: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "application_id": v.string(), "content_type": v.picklist(["image/jpeg","image/png","application/pdf"]), "size": v.pipe(v.number(), v.finite(), v.safeInteger()), "created_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Method: v.GenericSchema = v.picklist(["real_name_identity_check","school_sso","student_email_outbound_otp","student_email_inbound_challenge","manual_material_review"]);
export const s_MethodCapabilities: v.GenericSchema = v.pipe(v.strictObject({ "study_stage_required": v.boolean(), "allowed_kinds": v.optional(v.pipe(v.array(v.lazy(() => s_Kind)), v.maxLength(1000), v.check(hasUniqueItems))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_MethodDescriptionKeys: v.GenericSchema = v.pipe(v.record(v.string(), v.pipe(v.string(), codePointMaxLength(128), v.regex(new RegExp("^verification\\.methodDescriptions\\.[a-z_]+$", "u")))), v.check((val) => Object.keys(val).length <= 5));
export const s_Operation: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "state": v.picklist(["processing","completed","failed"]), "code": v.string(), "expires_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Problem: v.GenericSchema = v.pipe(v.looseObject({ "code": v.string(), "operation_id": v.optional(v.string()), "retry_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "retry_after_seconds": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1))), "remaining_attempts": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RateLimitedProblem: v.GenericSchema = v.pipe(v.unknown(), v.check((val) => [v.lazy(() => s_Problem), v.pipe(v.record(v.string(), v.unknown()), v.check((val) => Object.keys(val).length <= 1000))].every((s) => v.safeParse(s, val).success)));
export const s_RemovalInput: v.GenericSchema = v.pipe(v.strictObject({ "kind": v.picklist(["revoke","delete"]), "reason": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(500)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RemovalRequest: v.GenericSchema = v.pipe(v.looseObject({ "target_type": v.optional(v.picklist(["student","teacher"])), "id": v.string(), "credential_id": v.string(), "school_id": v.string(), "kind": v.picklist(["revoke","delete"]), "state": v.picklist(["pending","approved","rejected"]), "reason": v.string(), "note": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "created_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReviewInput: v.GenericSchema = v.pipe(v.strictObject({ "decision": v.picklist(["approve","reject","supplement"]), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "expires_at": v.optional(v.nullable(v.pipe(v.string(), v.check(isDateTime)))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_School: v.GenericSchema = v.pipe(v.strictObject({ "method_description_keys": v.optional(v.lazy(() => s_MethodDescriptionKeys)), "method_capabilities": v.optional(v.pipe(v.record(v.string(), v.lazy(() => s_MethodCapabilities)), v.check((val) => Object.keys(val).length <= 1000))), "profile_schema": v.optional(v.string()), "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "enabled": v.boolean(), "methods": v.pipe(v.array(v.lazy(() => s_Method)), v.maxLength(5), v.check(hasUniqueItems)), "notice_version": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "opening_date": v.string(), "newcomer_days": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(366)), "school_data_recheck_days": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(365))), "email_domain": v.pipe(v.string(), codePointMaxLength(253)), "material_types": v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64))), v.minLength(0), v.maxLength(20), v.check(hasUniqueItems)), "teacher_enabled": v.optional(v.boolean()), "teacher_material_types": v.optional(v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64))), v.maxLength(20), v.check(hasUniqueItems))), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolChallenge: v.GenericSchema = v.pipe(v.strictObject({ "id": v.string(), "state": v.picklist(["processing","waiting_sms","authenticated","failed","cancelled","expired"]), "code": v.string(), "masked_phone": v.string(), "expires_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolChallengeInput: v.GenericSchema = v.pipe(v.strictObject({ "action": v.picklist(["poll","submit_sms","cancel"]), "challenge_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "code": v.optional(v.pipe(v.string(), codePointMaxLength(8))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolDataAuthorization: v.GenericSchema = v.pipe(v.strictObject({ "state": v.picklist(["inactive","active","historical"]), "verified_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "authorized_through": v.optional(v.lazy(() => s_SchoolDataTerm)), "history_consent_required": v.optional(v.boolean()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolDataHistoryConsent: v.GenericSchema = v.pipe(v.strictObject({ "accepted": v.union([v.literal(true)]), "history_notice_version": v.lazy(() => s_SchoolDataHistoryNoticeVersion) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolDataHistoryNoticeVersion: v.GenericSchema = v.picklist(["termscope-v1"]);
export const s_SchoolDataRecheckReceipt: v.GenericSchema = v.pipe(v.strictObject({ "scheduled": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolDataRecheckRequest: v.GenericSchema = v.pipe(v.strictObject({ "credential_id": v.optional(v.pipe(v.string(), codePointMaxLength(128))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolDataSubmission: v.GenericSchema = v.pipe(v.strictObject({ "student_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "password": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "accepted": v.boolean(), "history_notice_version": v.optional(v.lazy(() => s_SchoolDataHistoryNoticeVersion)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SchoolDataTerm: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "year": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1900), v.maxValue(2200)), "season": v.picklist(["spring","summer","autumn"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Stage: v.GenericSchema = v.picklist(["bachelor","master","doctor","other","unknown"]);
export const s_StudentProfile: v.GenericSchema = v.pipe(v.strictObject({ "school_id": v.string(), "data_status": v.picklist(["complete","partial","reference_only","unavailable"]), "schema": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "collected_at": v.nullable(v.pipe(v.string(), v.check(isDateTime))), "source_revision": v.string(), "fields": v.pipe(v.record(v.string(), v.unknown()), v.check((val) => Object.keys(val).length <= 64)), "field_sources": v.pipe(v.record(v.string(), v.string()), v.check((val) => Object.keys(val).length <= 1000)), "raw_data": v.optional(v.pipe(v.string(), codePointMaxLength(1048576))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Suggestion: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "name": v.string(), "website": v.string(), "state": v.picklist(["pending","approved","rejected"]), "note": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_SuggestionInput: v.GenericSchema = v.pipe(v.strictObject({ "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "website": v.pipe(v.string(), codePointMaxLength(500), v.check(isUri), v.regex(new RegExp("^[Hh][Tt][Tt][Pp][Ss]://[^/@?#]+([/?#]|$)", "u"))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Summary: v.GenericSchema = v.pipe(v.looseObject({ "campus_eligibility": v.boolean(), "teacher_verified": v.boolean(), "identity_verified": v.boolean(), "identity_masked": v.optional(v.lazy(() => s_IdentityMasked)), "evaluated_at": v.pipe(v.string(), v.check(isDateTime)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "next_evaluation_at": v.nullable(v.pipe(v.string(), v.check(isDateTime))), "next_evaluation_school_id": v.optional(v.string()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TeacherCreateInput: v.GenericSchema = v.pipe(v.strictObject({ "school_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "notice_version": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "consent": v.union([v.literal(true)]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TeacherCredential: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "school_id": v.string(), "teacher_ids": v.pipe(v.array(v.string()), v.maxLength(1000)), "state": v.picklist(["active","revoked","expired"]), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "verified_at": v.pipe(v.string(), v.check(isDateTime)), "expires_at": v.nullable(v.pipe(v.string(), v.check(isDateTime))), "source": v.string(), "note": v.string(), "disclosures": v.lazy(() => s_TeacherDisclosures) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TeacherDisclosureInput: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "disclosures": v.lazy(() => s_TeacherDisclosures) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TeacherDisclosures: v.GenericSchema = v.pipe(v.array(v.picklist(["real_name","teacher","gender","organization"])), v.maxLength(4), v.check(hasUniqueItems));
export const s_TeacherForm: v.GenericSchema = v.pipe(v.strictObject({ "name": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "organization": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(100)), "gender": v.optional(v.pipe(v.string(), codePointMaxLength(32))), "email": v.pipe(v.string(), codePointMaxLength(254)), "material_type": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)), "material_ids": v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(64))), v.minLength(1), v.maxLength(5), v.check(hasUniqueItems)), "disclosures": v.lazy(() => s_TeacherDisclosures), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TeacherReviewInput: v.GenericSchema = v.pipe(v.strictObject({ "decision": v.picklist(["approve","reject","supplement"]), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "teacher_ids": v.optional(v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))), v.maxLength(100), v.check(hasUniqueItems))), "expires_at": v.optional(v.nullable(v.pipe(v.string(), v.check(isDateTime)))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_VerifyInput: v.GenericSchema = v.pipe(
  v.strictObject({
    student_id: v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(64)),
    name: v.pipe(v.string(), codePointMaxLength(100)),
    document_number: v.pipe(v.string(), codePointMaxLength(32)),
    password: v.pipe(v.string(), codePointMaxLength(256)),
  }),
  v.check((val) => {
    const realName = [...val.name].length >= 2 && [...val.document_number].length >= 3 && val.password === '';
    const sso = val.name === '' && val.document_number === '' && [...val.password].length >= 1;
    return realName !== sso;
  }),
);

export const verificationSchemas: Record<string, v.GenericSchema> = {
  "AdminOverview": s_AdminOverview,
  "Application": s_Application,
  "AttemptLimits": s_AttemptLimits,
  "AttemptPolicy": s_AttemptPolicy,
  "AttemptPolicyInput": s_AttemptPolicyInput,
  "CaptureSession": s_CaptureSession,
  "CreateApplication": s_CreateApplication,
  "Credential": s_Credential,
  "CredentialActionInput": s_CredentialActionInput,
  "DecisionInput": s_DecisionInput,
  "DocumentType": s_DocumentType,
  "EmailChallenge": s_EmailChallenge,
  "EmailInput": s_EmailInput,
  "EmailTransferConsentInput": s_EmailTransferConsentInput,
  "EmailTransferConsentStatus": s_EmailTransferConsentStatus,
  "EmailTransferDocument": s_EmailTransferDocument,
  "EmailTransferWithdrawal": s_EmailTransferWithdrawal,
  "FaceIDLimits": s_FaceIDLimits,
  "FaceIDPolicy": s_FaceIDPolicy,
  "FaceIDPolicyInput": s_FaceIDPolicyInput,
  "IdentityInput": s_IdentityInput,
  "IdentityMasked": s_IdentityMasked,
  "Job": s_Job,
  "Kind": s_Kind,
  "ManualInput": s_ManualInput,
  "MarketConsentInput": s_MarketConsentInput,
  "MarketConsentNotice": s_MarketConsentNotice,
  "MarketConsentState": s_MarketConsentState,
  "MarketPolicy": s_MarketPolicy,
  "MarketPolicyInput": s_MarketPolicyInput,
  "Material": s_Material,
  "Method": s_Method,
  "MethodCapabilities": s_MethodCapabilities,
  "MethodDescriptionKeys": s_MethodDescriptionKeys,
  "Operation": s_Operation,
  "Problem": s_Problem,
  "RateLimitedProblem": s_RateLimitedProblem,
  "RemovalInput": s_RemovalInput,
  "RemovalRequest": s_RemovalRequest,
  "ReviewInput": s_ReviewInput,
  "School": s_School,
  "SchoolChallenge": s_SchoolChallenge,
  "SchoolChallengeInput": s_SchoolChallengeInput,
  "SchoolDataAuthorization": s_SchoolDataAuthorization,
  "SchoolDataHistoryConsent": s_SchoolDataHistoryConsent,
  "SchoolDataHistoryNoticeVersion": s_SchoolDataHistoryNoticeVersion,
  "SchoolDataRecheckReceipt": s_SchoolDataRecheckReceipt,
  "SchoolDataRecheckRequest": s_SchoolDataRecheckRequest,
  "SchoolDataSubmission": s_SchoolDataSubmission,
  "SchoolDataTerm": s_SchoolDataTerm,
  "Stage": s_Stage,
  "StudentProfile": s_StudentProfile,
  "Suggestion": s_Suggestion,
  "SuggestionInput": s_SuggestionInput,
  "Summary": s_Summary,
  "TeacherCreateInput": s_TeacherCreateInput,
  "TeacherCredential": s_TeacherCredential,
  "TeacherDisclosureInput": s_TeacherDisclosureInput,
  "TeacherDisclosures": s_TeacherDisclosures,
  "TeacherForm": s_TeacherForm,
  "TeacherReviewInput": s_TeacherReviewInput,
  "VerifyInput": s_VerifyInput,
};
