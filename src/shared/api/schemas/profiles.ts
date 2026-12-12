/* Static Valibot schemas aligned with @stuhelper/sdk (profiles) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, isDateTime, isUuid } from "../validate";

export const s_NicknameReviewItem: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), v.check(isUuid)), "profile_id": v.pipe(v.string(), v.check(isUuid)), "nickname": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(20)), "submitted_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_NicknameReviewPage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_NicknameReviewItem)), v.maxLength(1000)), "next_cursor": v.optional(v.pipe(v.string(), v.check(isUuid))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_NicknameReviewReceipt: v.GenericSchema = v.pipe(v.strictObject({ "id": v.pipe(v.string(), v.check(isUuid)), "decision": v.picklist(["approve","reject"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ProfileScreeningRule: v.GenericSchema = v.pipe(v.strictObject({ "enabled": v.boolean(), "local_rule": v.picklist(["pass","reject","refer"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ProfileScreeningSettings: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)), "nickname": v.lazy(() => s_ProfileScreeningRule), "avatar": v.lazy(() => s_ProfileScreeningRule) }), v.check((val) => Object.keys(val).length <= 1000));

export const profilesSchemas: Record<string, v.GenericSchema> = {
  "NicknameReviewItem": s_NicknameReviewItem,
  "NicknameReviewPage": s_NicknameReviewPage,
  "NicknameReviewReceipt": s_NicknameReviewReceipt,
  "ProfileScreeningRule": s_ProfileScreeningRule,
  "ProfileScreeningSettings": s_ProfileScreeningSettings,
};
