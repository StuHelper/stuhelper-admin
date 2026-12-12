/* Static Valibot schemas aligned with @stuhelper/sdk (contribution) */
import * as v from "valibot";
import { hasUniqueItems } from "../validate";

export const s_AdminPolicy: v.GenericSchema = v.pipe(v.strictObject({ "current": v.lazy(() => s_PolicyRevision), "registered_adapters": v.pipe(v.array(v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u")))), v.maxLength(20), v.check(hasUniqueItems)), "max_per_owner_ceiling": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(1), v.maxValue(100)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyControls: v.GenericSchema = v.pipe(v.strictObject({ "adapters": v.pipe(v.array(v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", "u")))), v.maxLength(20), v.check(hasUniqueItems)), "min_bytes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(70368744177664)), "max_bytes": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(70368744177664)), "min_term_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(31622400)), "max_term_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(31622400)), "exit_target_seconds": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(31622400)), "max_per_owner": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(1), v.maxValue(100)), "renewal_notice_seconds": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1), v.maxValue(31622400))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PolicyRevision: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "settings": v.lazy(() => s_PolicyControls) }), v.check((val) => Object.keys(val).length <= 1000));

export const contributionSchemas: Record<string, v.GenericSchema> = {
  "AdminPolicy": s_AdminPolicy,
  "PolicyControls": s_PolicyControls,
  "PolicyRevision": s_PolicyRevision,
};
