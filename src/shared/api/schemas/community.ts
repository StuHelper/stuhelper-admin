/* Static Valibot schemas aligned with @stuhelper/sdk (community) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, isDateTime } from "../validate";

export const s_Author: v.GenericSchema = v.pipe(
  v.strictObject({
    "anonymous": v.boolean(),
    "display_name": v.pipe(v.string(), codePointMaxLength(128)),
    "display_id": v.optional(v.pipe(v.string(), codePointMaxLength(128))),
    "is_viewer": v.boolean(),
  }),
  v.check((val) => Object.keys(val).length <= 1000),
);

export const s_LinkedTarget: v.GenericSchema = v.pipe(
  v.strictObject({
    "kind": v.picklist(["course", "teacher", "resource", "boya_course"]),
    "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)),
  }),
  v.check((val) => Object.keys(val).length <= 1000),
);

export const s_MutualAid: v.GenericSchema = v.pipe(
  v.strictObject({
    "status": v.picklist(["open", "in_progress", "completed", "closed"]),
    "campus": v.optional(v.pipe(v.string(), codePointMaxLength(128))),
    "location": v.optional(v.pipe(v.string(), codePointMaxLength(256))),
    "event_time": v.optional(v.pipe(v.string(), v.check(isDateTime))),
    "deadline_at": v.optional(v.pipe(v.string(), v.check(isDateTime))),
    "reward_text": v.optional(v.pipe(v.string(), codePointMaxLength(256))),
    "contact_hint": v.optional(v.pipe(v.string(), codePointMaxLength(256))),
    "boya_course_id": v.optional(v.pipe(v.string(), codePointMaxLength(128))),
  }),
  v.check((val) => Object.keys(val).length <= 1000),
);

export const s_BoyaAttendanceTag: v.GenericSchema = v.pipe(
  v.strictObject({
    "method": v.picklist(["self", "qr", "signature", "roll_call"]),
    "stages": v.pipe(v.array(v.picklist(["check_in", "check_out"])), v.minLength(1), v.maxLength(2)),
    "has_location": v.optional(v.boolean()),
  }),
  v.check((val) => Object.keys(val).length <= 1000),
);

export const s_BoyaQrAttachment: v.GenericSchema = v.pipe(
  v.strictObject({
    "qr_payload": v.optional(v.pipe(v.string(), codePointMaxLength(2048))),
    "image": v.optional(v.pipe(v.string(), codePointMaxLength(256))),
  }),
  v.check((val) => Object.keys(val).length <= 1000),
);

export const s_AdminEntry: v.GenericSchema = v.pipe(
  v.strictObject({
    "id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)),
    "kind": v.picklist(["community_post", "community_comment", "boya_material"]),
    "school_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)),
    "parent_id": v.optional(v.pipe(v.string(), codePointMaxLength(128))),
    "state": v.picklist(["pending_review", "published", "restricted", "removed", "deleted"]),
    "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)),
    "anonymous": v.boolean(),
    "author": v.lazy(() => s_Author),
    "zone": v.optional(v.picklist(["square", "mutual_aid"])),
    "channel": v.optional(v.picklist(["course", "resource", "campus", "market", "team", "errand", "agency", "boya"])),
    "title": v.optional(v.pipe(v.string(), codePointMaxLength(500))),
    "body": v.optional(v.pipe(v.string(), codePointMaxLength(20000))),
    "tags": v.optional(v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(64))), v.maxLength(20))),
    "images": v.optional(v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(256))), v.maxLength(20))),
    "linked_target": v.optional(v.lazy(() => s_LinkedTarget)),
    "mutual_aid": v.optional(v.lazy(() => s_MutualAid)),
    "attendance_tags": v.optional(v.pipe(v.array(v.lazy(() => s_BoyaAttendanceTag)), v.maxLength(10))),
    "check_in_attachment": v.optional(v.lazy(() => s_BoyaQrAttachment)),
    "check_out_attachment": v.optional(v.lazy(() => s_BoyaQrAttachment)),
    "created_at": v.pipe(v.string(), v.check(isDateTime)),
    "updated_at": v.pipe(v.string(), v.check(isDateTime)),
  }),
  v.check((val) => Object.keys(val).length <= 1000),
);

export const communitySchemas: Record<string, v.GenericSchema> = {
  "AdminEntry": s_AdminEntry,
  "Author": s_Author,
  "BoyaAttendanceTag": s_BoyaAttendanceTag,
  "BoyaQrAttachment": s_BoyaQrAttachment,
  "LinkedTarget": s_LinkedTarget,
  "MutualAid": s_MutualAid,
};
