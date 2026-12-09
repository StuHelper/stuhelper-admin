/* Static Valibot schemas aligned with @stuhelper/sdk (platform-eligibility) */
import * as v from "valibot";
import { hasUniqueItems } from "../validate";

export const s_Condition: v.GenericSchema = v.picklist(["content_access","campus_eligibility","phone_bound","identity_verified"]);
export const s_Rule: v.GenericSchema = v.pipe(v.strictObject({ "version": v.string(), "conditions": v.pipe(v.array(v.picklist(["content_access","campus_eligibility","phone_bound","identity_verified"])), v.maxLength(5), v.check(hasUniqueItems)), "source": v.optional(v.lazy(() => s_RuleSource)), "global_conditions": v.optional(v.pipe(v.array(v.lazy(() => s_Condition)), v.maxLength(5), v.check(hasUniqueItems))), "supported_conditions": v.optional(v.pipe(v.array(v.picklist(["content_access","campus_eligibility","phone_bound","identity_verified"])), v.maxLength(5), v.check(hasUniqueItems))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RuleSource: v.GenericSchema = v.picklist(["initial_default","global","school_override"]);

export const platform_eligibilitySchemas: Record<string, v.GenericSchema> = {
  "Condition": s_Condition,
  "Rule": s_Rule,
  "RuleSource": s_RuleSource,
};
