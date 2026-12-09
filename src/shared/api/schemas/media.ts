/* Static Valibot schemas aligned with @stuhelper/sdk (media) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime } from "../validate";

export const s_LifecyclePolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "upload_ttl_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(86400)), "unreferenced_ttl_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(86400)), "pending_approval_ttl_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(60), v.maxValue(86400)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OperationalLimits: v.GenericSchema = v.pipe(v.strictObject({ "max_open_uploads": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100)), "max_files_per_owner": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10000)), "max_versions": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100)), "max_archive_files": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100)), "max_archive_bytes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1073741824)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OperationalPolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "max_open_uploads": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100)), "max_files_per_owner": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(10000)), "max_versions": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100)), "max_archive_files": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(100)), "max_archive_bytes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1073741824)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_OperationalPolicyView: v.GenericSchema = v.pipe(v.strictObject({ "policy": v.lazy(() => s_OperationalPolicy), "limits": v.lazy(() => s_OperationalLimits) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PendingProfileAvatarReview: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "content_type": v.string(), "size": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "created_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PendingProfileAvatarReviewPage: v.GenericSchema = v.pipe(v.looseObject({ "items": v.pipe(v.array(v.lazy(() => s_PendingProfileAvatarReview)), v.maxLength(1000)), "next_cursor": v.optional(v.string()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PurposePolicy: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "allowed_types": v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(255))), v.minLength(1), v.maxLength(32), v.check(hasUniqueItems)), "max_size": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1073741824)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PurposePolicyView: v.GenericSchema = v.pipe(v.strictObject({ "purpose": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u"))), "module": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u"))), "policy": v.lazy(() => s_PurposePolicy), "limits": v.lazy(() => s_PurposeUploadLimits) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PurposePolicyViewList: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_PurposePolicyView)), v.maxLength(64)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PurposeUploadLimits: v.GenericSchema = v.pipe(v.strictObject({ "allowed_types": v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(255))), v.minLength(1), v.maxLength(32), v.check(hasUniqueItems)), "max_size": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1073741824)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RejectionReason: v.GenericSchema = v.picklist(["copyright_violation","wrong_course","unreadable_content","duplicate_content","policy_violation"]);
export const s_Version: v.GenericSchema = v.pipe(v.strictObject({ "id": v.string(), "file_id": v.string(), "number": v.pipe(v.number(), v.finite(), v.safeInteger()), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "upload_id": v.string(), "filename": v.string(), "content_type": v.string(), "size": v.pipe(v.number(), v.finite(), v.safeInteger()), "uploaded_bytes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "sha256": v.string(), "state": v.lazy(() => s_VersionState), "approved": v.boolean(), "upload_expires_at": v.pipe(v.string(), v.check(isDateTime)), "retain_until": v.pipe(v.string(), v.check(isDateTime)), "cleanup_complete": v.boolean(), "error_code": v.lazy(() => s_VersionErrorCode), "rejection_reason": v.optional(v.lazy(() => s_RejectionReason)), "reused": v.optional(v.boolean()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_VersionErrorCode: v.GenericSchema = v.picklist(["","media_integrity_failed","media_content_type_rejected","media_upload_expired","media_upload_result_unconfirmed","media_unavailable","media_permission_denied","media_conflict","media_capacity_unavailable","media_transfer_busy"]);
export const s_VersionState: v.GenericSchema = v.picklist(["created","uploading","verifying","awaiting_approval","approved","ready","cancelled","expired","rejected","deleting","deleted"]);

export const mediaSchemas: Record<string, v.GenericSchema> = {
  "LifecyclePolicy": s_LifecyclePolicy,
  "OperationalLimits": s_OperationalLimits,
  "OperationalPolicy": s_OperationalPolicy,
  "OperationalPolicyView": s_OperationalPolicyView,
  "PendingProfileAvatarReview": s_PendingProfileAvatarReview,
  "PendingProfileAvatarReviewPage": s_PendingProfileAvatarReviewPage,
  "PurposePolicy": s_PurposePolicy,
  "PurposePolicyView": s_PurposePolicyView,
  "PurposePolicyViewList": s_PurposePolicyViewList,
  "PurposeUploadLimits": s_PurposeUploadLimits,
  "RejectionReason": s_RejectionReason,
  "Version": s_Version,
  "VersionErrorCode": s_VersionErrorCode,
  "VersionState": s_VersionState,
};
