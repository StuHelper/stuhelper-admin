/* Static Valibot schemas aligned with @stuhelper/sdk (reviews) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isDateTime } from "../validate";

export const s_AdminEntry: v.GenericSchema = v.pipe(v.strictObject({ "id": v.lazy(() => s_PublicEntryID), "root_id": v.lazy(() => s_PublicEntryID), "parent_id": v.optional(v.lazy(() => s_PublicEntryID)), "school_id": v.string(), "input": v.lazy(() => s_Input), "author_handle": v.string(), "anonymous": v.boolean(), "state": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "created_at": v.pipe(v.string(), v.check(isDateTime)), "updated_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "published_at": v.nullable(v.pipe(v.string(), v.check(isDateTime))), "featured": v.optional(v.boolean()), "review_requested": v.optional(v.boolean()), "moderation_reason_code": v.optional(v.lazy(() => s_ModerationReasonCode)), "change_reason": v.optional(v.string()), "change_origin": v.optional(v.string()), "appends": v.optional(v.pipe(v.array(v.lazy(() => s_Append)), v.maxLength(10))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminPage: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_AdminEntry)), v.maxLength(1000)), "next": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Append: v.GenericSchema = v.pipe(v.strictObject({ "id": v.string(), "body": v.pipe(v.string(), codePointMaxLength(4000)), "state": v.picklist(["published","pending","rejected"]), "created_at": v.pipe(v.string(), v.check(isDateTime)), "review_requested": v.optional(v.boolean()) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AssessmentMethod: v.GenericSchema = v.picklist(["closed_book","open_book","project_or_paper","presentation","mixed"]);
export const s_AttributionPreview: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "evidence_revision": v.string(), "teacher_ids": v.pipe(v.array(v.string()), v.maxLength(1000)), "previous_teacher_ids": v.pipe(v.array(v.string()), v.maxLength(1000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_DisclosureKey: v.GenericSchema = v.picklist(["gender","department","real_name","teacher","organization"]);
export const s_Grade: v.GenericSchema = v.pipe(v.unknown(), v.check((val) => [v.lazy(() => s_GradePercent), v.lazy(() => s_GradeFiveLevel), v.lazy(() => s_GradeTwoLevel), v.lazy(() => s_GradeWithdrawn)].filter((s) => v.safeParse(s, val).success).length === 1));
export const s_GradeFiveLevel: v.GenericSchema = v.pipe(v.strictObject({ "scale": v.picklist(["five_level"]), "value": v.picklist(["excellent","good","medium","pass","fail"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_GradePercent: v.GenericSchema = v.pipe(v.strictObject({ "scale": v.picklist(["percent"]), "value": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(100)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_GradeTwoLevel: v.GenericSchema = v.pipe(v.strictObject({ "scale": v.picklist(["two_level"]), "value": v.picklist(["pass","fail"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_GradeWithdrawn: v.GenericSchema = v.pipe(v.strictObject({ "scale": v.picklist(["withdrawn"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_HeatWeightSettings: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "weights": v.lazy(() => s_HeatWeights), "window_days": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(366))), "verified_window_days": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(366))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_HeatWeights: v.GenericSchema = v.pipe(v.strictObject({ "view_weight": v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1000000)), "favorite_weight": v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1000000)), "review_weight": v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1000000)), "interaction_weight": v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1000000)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Input: v.GenericSchema = v.pipe(v.strictObject({ "kind": v.picklist(["course","mentor","reply"]), "target_id": v.string(), "parent_id": v.optional(v.lazy(() => s_PublicEntryID)), "term_id": v.optional(v.string()), "teacher_ids": v.optional(v.lazy(() => s_TeacherSelection)), "grade": v.optional(v.lazy(() => s_Grade)), "title": v.pipe(v.string(), codePointMaxLength(200)), "body": v.pipe(v.string(), codePointMaxLength(16000)), "ratings": v.pipe(v.array(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(5))), v.minLength(5), v.maxLength(5)), "signed": v.boolean(), "disclosures": v.optional(v.pipe(v.array(v.lazy(() => s_DisclosureKey)), v.maxLength(6), v.check(hasUniqueItems))), "assessment_method": v.optional(v.lazy(() => s_AssessmentMethod)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ModerationReasonCode: v.GenericSchema = v.picklist(["pending_review","spam","personal_attack","privacy_leak","wrong_teacher","academic_integrity","low_quality","policy_violation","other"]);
export const s_Presentation: v.GenericSchema = v.pipe(v.strictObject({ "school_id": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "rating_texts": v.lazy(() => s_RatingTexts) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PresentationView: v.GenericSchema = v.pipe(v.strictObject({ "effective": v.lazy(() => s_Presentation), "configured": v.nullable(v.pipe(v.strictObject({ "school_id": v.string(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "rating_texts": v.lazy(() => s_RatingTexts) }), v.check((val) => Object.keys(val).length <= 1000))), "source": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PublicEntryID: v.GenericSchema = v.pipe(v.string(), codePointMinLength(12), codePointMaxLength(12), v.regex(new RegExp("^[0-9A-Za-z]{12}$", "u")));
export const s_RatingTexts: v.GenericSchema = v.pipe(v.record(v.string(), v.pipe(v.array(v.pipe(v.array(v.pipe(v.string(), codePointMaxLength(100))), v.minLength(6), v.maxLength(6))), v.minLength(5), v.maxLength(5))), v.check((val) => Object.keys(val).length <= 1000));
export const s_RecommendationPolicySettings: v.GenericSchema = v.pipe(v.strictObject({ "minimum_samples": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(1000)), "strongly_recommended_at": v.pipe(v.number(), v.finite(), v.minValue(1), v.maxValue(5)), "recommended_at": v.pipe(v.number(), v.finite(), v.minValue(1), v.maxValue(5)), "average_at": v.pipe(v.number(), v.finite(), v.minValue(1), v.maxValue(5)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_TeacherSelection: v.GenericSchema = v.pipe(v.array(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(new RegExp("^[A-Za-z0-9_.:-]+$", "u")))), v.maxLength(100), v.check(hasUniqueItems));

export const reviewsSchemas: Record<string, v.GenericSchema> = {
  "AdminEntry": s_AdminEntry,
  "AdminPage": s_AdminPage,
  "Append": s_Append,
  "AssessmentMethod": s_AssessmentMethod,
  "AttributionPreview": s_AttributionPreview,
  "DisclosureKey": s_DisclosureKey,
  "Grade": s_Grade,
  "GradeFiveLevel": s_GradeFiveLevel,
  "GradePercent": s_GradePercent,
  "GradeTwoLevel": s_GradeTwoLevel,
  "GradeWithdrawn": s_GradeWithdrawn,
  "HeatWeightSettings": s_HeatWeightSettings,
  "HeatWeights": s_HeatWeights,
  "Input": s_Input,
  "ModerationReasonCode": s_ModerationReasonCode,
  "Presentation": s_Presentation,
  "PresentationView": s_PresentationView,
  "PublicEntryID": s_PublicEntryID,
  "RatingTexts": s_RatingTexts,
  "RecommendationPolicySettings": s_RecommendationPolicySettings,
  "TeacherSelection": s_TeacherSelection,
};
