/* Static Valibot schemas aligned with @stuhelper/sdk (profiles) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, isDateTime, isUuid } from "../validate";

export const s_NicknameReviewItem: v.GenericSchema = v.object({ "id": v.pipe(v.string(), v.check(isUuid)), "profile_id": v.pipe(v.string(), v.check(isUuid)), "nickname": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(20)), "submitted_at": v.pipe(v.string(), v.check(isDateTime)) });
export const s_NicknameReviewPage: v.GenericSchema = v.object({ "items": v.pipe(v.array(v.lazy(() => s_NicknameReviewItem)), v.maxLength(1000)), "next_cursor": v.optional(v.pipe(v.string(), v.check(isUuid))) });
export const s_NicknameReviewReceipt: v.GenericSchema = v.object({ "id": v.pipe(v.string(), v.check(isUuid)), "decision": v.picklist(["approve","reject"]) });
export const s_ProfileScreeningRule: v.GenericSchema = v.object({ "enabled": v.boolean(), "local_rule": v.picklist(["pass","reject","refer"]) });
export const s_ProfileScreeningSettings: v.GenericSchema = v.object({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(9007199254740991)), "nickname": v.lazy(() => s_ProfileScreeningRule), "avatar": v.lazy(() => s_ProfileScreeningRule) });

export const profilesSchemas: Record<string, v.GenericSchema> = {
  "NicknameReviewItem": s_NicknameReviewItem,
  "NicknameReviewPage": s_NicknameReviewPage,
  "NicknameReviewReceipt": s_NicknameReviewReceipt,
  "ProfileScreeningRule": s_ProfileScreeningRule,
  "ProfileScreeningSettings": s_ProfileScreeningSettings,
};
