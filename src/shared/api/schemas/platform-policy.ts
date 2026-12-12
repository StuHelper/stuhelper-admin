/* Static Valibot schemas aligned with @stuhelper/sdk (platform-policy) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, isDateTime } from "../validate";

export const s_Descriptor: v.GenericSchema = v.pipe(v.strictObject({ "key": v.pipe(v.string(), codePointMaxLength(128), v.regex(new RegExp("^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9_-]*)+$", "u"))), "module": v.string(), "scope": v.picklist(["global","school_overridable"]), "value_type": v.picklist(["int","duration_seconds","bytes","bool","string","enum","int_array"]), "unit": v.optional(v.string()), "default": v.lazy(() => s_Value), "min": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger())), "max": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger())), "enum_values": v.optional(v.pipe(v.array(v.string()), v.maxLength(1000))), "title_key": v.string(), "description_key": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Policy: v.GenericSchema = v.pipe(v.strictObject({ "key": v.pipe(v.string(), codePointMaxLength(128), v.regex(new RegExp("^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9_-]*)+$", "u"))), "school_id": v.optional(v.pipe(v.string(), v.regex(new RegExp("^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$", "u")))), "value": v.lazy(() => s_Value), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "source": v.picklist(["default","global","school"]) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Revision: v.GenericSchema = v.pipe(v.strictObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "value": v.lazy(() => s_Value), "previous_value": v.lazy(() => s_Value), "updated_by": v.string(), "reason": v.pipe(v.string(), codePointMinLength(4), codePointMaxLength(512)), "updated_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Value: v.GenericSchema = v.unknown();

export const platform_policySchemas: Record<string, v.GenericSchema> = {
  "Descriptor": s_Descriptor,
  "Policy": s_Policy,
  "Revision": s_Revision,
  "Value": s_Value,
};
