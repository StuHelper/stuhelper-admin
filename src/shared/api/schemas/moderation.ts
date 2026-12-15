/* Static Valibot schemas aligned with @stuhelper/sdk (moderation) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime } from "../validate";

export const s_BatchOutcome: v.GenericSchema = v.object({ "id": v.string(), "state": v.string(), "code": v.string() });
export const s_BatchPreview: v.GenericSchema = v.object({ "preview_token": v.string(), "items": v.pipe(v.array(v.lazy(() => s_BatchOutcome)), v.maxLength(1000)) });
export const s_Decision: v.GenericSchema = v.object({ "id": v.string(), "object_id": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "action": v.picklist(["publish","reject","hide","restore","delete","edit","identity","dismiss","feature","unfeature","reassign","approve_append","reject_append"]), "body": v.optional(v.string()), "subject": v.optional(v.string()), "signed": v.optional(v.boolean()), "category": v.optional(v.lazy(() => s_ViolationCategory)), "reason": v.string(), "author_handle": v.optional(v.pipe(v.string(), codePointMaxLength(128))), "teacher_ids": v.optional(v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))), v.maxLength(100), v.check(hasUniqueItems))), "evidence_revision": v.optional(v.string()), "append_id": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))) });
export const s_Feedback: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMaxLength(256)), "sender": v.pipe(v.string(), codePointMaxLength(320)), "subject": v.pipe(v.string(), codePointMaxLength(500)), "body": v.pipe(v.string(), codePointMaxLength(200000)), "authentication_results": v.pipe(v.string(), codePointMaxLength(4096)), "suspicious": v.boolean(), "state": v.picklist(["new","processing","resolved","spam"]), "assignee": v.pipe(v.string(), codePointMaxLength(256)), "related_task_id": v.optional(v.pipe(v.string(), codePointMaxLength(128))), "related_object_id": v.optional(v.pipe(v.string(), codePointMaxLength(145))), "note": v.pipe(v.string(), codePointMaxLength(10000)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "received_at": v.pipe(v.string(), v.check(isDateTime)), "closed_at": v.nullable(v.pipe(v.string(), v.check(isDateTime))), "attachments": v.pipe(v.array(v.lazy(() => s_FeedbackAttachment)), v.maxLength(1000)), "replies": v.pipe(v.array(v.lazy(() => s_FeedbackReply)), v.maxLength(1000)) });
export const s_FeedbackAttachment: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMaxLength(256)), "name": v.pipe(v.string(), codePointMaxLength(256)), "content_type": v.pipe(v.string(), codePointMaxLength(256)), "size": v.pipe(v.number(), v.finite(), v.safeInteger()), "status": v.picklist(["stored","rejected"]) });
export const s_FeedbackPage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_Feedback)), v.maxLength(1000)), "next_cursor": v.pipe(v.string(), codePointMaxLength(256)) });
export const s_FeedbackReply: v.GenericSchema = v.object({ "id": v.pipe(v.string(), codePointMaxLength(256)), "body": v.pipe(v.string(), codePointMaxLength(20000)), "actor": v.pipe(v.string(), codePointMaxLength(256)), "state": v.picklist(["sending","sent","failed","unknown"]), "created_at": v.pipe(v.string(), v.check(isDateTime)) });
export const s_Policy: v.GenericSchema = v.object({ "school_id": v.string(), "kind": v.string(), "mode": v.picklist(["published","pending","review"]), "blocked_terms": v.pipe(v.array(v.string()), v.maxLength(1000)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()) });
export const s_PolicyPreview: v.GenericSchema = v.object({ "result": v.picklist(["published","pending","review","blocked"]), "matched_terms": v.pipe(v.array(v.string()), v.maxLength(1000)), "effective_mode": v.picklist(["published","pending","review"]), "source": v.picklist(["default","global","school","candidate"]) });
export const s_PolicyView: v.GenericSchema = v.object({ "configured": v.nullable(v.object({ "school_id": v.string(), "kind": v.string(), "mode": v.picklist(["published","pending","review"]), "blocked_terms": v.pipe(v.array(v.string()), v.maxLength(1000)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()) })), "effective": v.lazy(() => s_Policy), "source": v.picklist(["default","global","school"]) });
export const s_QueueContentCounts: v.GenericSchema = v.object({ "course": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "mentor": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "reply": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "resource": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "teacher_homepage": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))), "community_post": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))), "community_comment": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))), "boya_material": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) });
export const s_QueueRequestCounts: v.GenericSchema = v.object({ "review": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "report": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "edit_request": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "delete_request": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "appeal": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) });
export const s_QueueSummary: v.GenericSchema = v.object({ "school_id": v.string(), "waiting": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "decided": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "failed": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "by_content_kind": v.lazy(() => s_QueueContentCounts), "by_request_kind": v.lazy(() => s_QueueRequestCounts), "by_category": v.pipe(v.record(v.string(), v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1))), v.check((val) => Object.keys(val).length <= 1000)) });
export const s_Saved: v.GenericSchema = v.object({ "ok": v.boolean() });
export const s_TaskPage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_TaskView)), v.maxLength(1000)), "next_cursor": v.pipe(v.string(), codePointMaxLength(256)) });
export const s_TaskSubmission: v.GenericSchema = v.object({ "object_id": v.string(), "kind": v.picklist(["report","edit_request","delete_request","review","appeal"]), "category": v.optional(v.lazy(() => s_ViolationCategory)), "reason": v.string(), "evidence": v.pipe(v.array(v.string()), v.maxLength(1000)), "proposed_body": v.optional(v.string()), "previous_task_id": v.optional(v.string()), "append_id": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128))) });
export const s_TaskView: v.GenericSchema = v.object({ "id": v.string(), "school_id": v.string(), "submission": v.lazy(() => s_TaskSubmission), "object_revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "state": v.string(), "created_at": v.pipe(v.string(), v.check(isDateTime)), "updated_at": v.pipe(v.string(), v.check(isDateTime)), "decision": v.optional(v.lazy(() => s_Decision)), "error_code": v.optional(v.string()), "content_kind": v.optional(v.string()), "previous_task_id": v.optional(v.string()), "can_appeal": v.optional(v.boolean()), "related_waiting_count": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0))) });
export const s_TeacherHomepageComplaintTarget: v.GenericSchema = v.object({ "object_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(145)), "school_id": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)), "visible": v.boolean() });
export const s_UpdateFeedbackReceipt: v.GenericSchema = v.object({ "id": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "state": v.picklist(["new","processing","resolved","spam"]) });
export const s_ViolationCategory: v.GenericSchema = v.picklist(["illegal_content","pornography","gambling_drugs","fraud","violence_threat","minors_harm","personal_attack","harassment_discrimination","defamation_rumor","privacy_leak","impersonation","copyright","other_ip","academic_integrity","leaked_exam","fake_review","wrong_teacher","wrong_info","spam","malware","duplicate","low_quality","author_update","other"]);

export const moderationSchemas: Record<string, v.GenericSchema> = {
  "BatchOutcome": s_BatchOutcome,
  "BatchPreview": s_BatchPreview,
  "Decision": s_Decision,
  "Feedback": s_Feedback,
  "FeedbackAttachment": s_FeedbackAttachment,
  "FeedbackPage": s_FeedbackPage,
  "FeedbackReply": s_FeedbackReply,
  "Policy": s_Policy,
  "PolicyPreview": s_PolicyPreview,
  "PolicyView": s_PolicyView,
  "QueueContentCounts": s_QueueContentCounts,
  "QueueRequestCounts": s_QueueRequestCounts,
  "QueueSummary": s_QueueSummary,
  "Saved": s_Saved,
  "TaskPage": s_TaskPage,
  "TaskSubmission": s_TaskSubmission,
  "TaskView": s_TaskView,
  "TeacherHomepageComplaintTarget": s_TeacherHomepageComplaintTarget,
  "UpdateFeedbackReceipt": s_UpdateFeedbackReceipt,
  "ViolationCategory": s_ViolationCategory,
};
