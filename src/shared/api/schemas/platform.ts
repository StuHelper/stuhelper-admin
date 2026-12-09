/* Static Valibot schemas aligned with @stuhelper/sdk (platform) */
import * as v from "valibot";
import { hasUniqueItems } from "../validate";

export const s_Capabilities: v.GenericSchema = v.pipe(v.looseObject({ "api_version": v.picklist([1]), "capabilities": v.pipe(v.array(v.string()), v.maxLength(1000), v.check(hasUniqueItems)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ModuleStatus: v.GenericSchema = v.pipe(v.looseObject({ "id": v.string(), "state": v.picklist(["disabled","starting","ready","stopping","stopped","failed"]), "health": v.optional(v.picklist(["available","unavailable","disabled"])) }), v.check((val) => Object.keys(val).length <= 1000));

export const platformSchemas: Record<string, v.GenericSchema> = {
  "Capabilities": s_Capabilities,
  "ModuleStatus": s_ModuleStatus,
};
