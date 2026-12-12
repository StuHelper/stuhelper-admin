/* Static Valibot schemas aligned with @stuhelper/sdk (qq-binding) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, isDateTime } from "../validate";

export const s_BotReplySettings: v.GenericSchema = v.pipe(v.strictObject({ "bot_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "display_name": v.pipe(v.string(), codePointMaxLength(128)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)), "replies": v.boolean(), "reply_messages": v.lazy(() => s_BotReplyTemplates) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_BotReplySettingsList: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_BotReplySettings)), v.maxLength(20)), "defaults": v.lazy(() => s_BotReplyTemplates) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_BotReplyTemplateSet: v.GenericSchema = v.pipe(v.strictObject({ "success": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "invalid": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "already_bound": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "conflict": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "conflict_with_ref": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "rate_limited": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "unavailable": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))), "notice": v.optional(v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(400))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_BotReplyTemplates: v.GenericSchema = v.pipe(v.strictObject({ "zh-CN": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "en-US": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "fr-FR": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "ru-RU": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "ja-JP": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "ko-KR": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "es-ES": v.optional(v.lazy(() => s_BotReplyTemplateSet)), "ar-EG": v.optional(v.lazy(() => s_BotReplyTemplateSet)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CodeGuideBotName: v.GenericSchema = v.pipe(v.strictObject({ "bot_id": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128)), "display_name": v.pipe(v.string(), codePointMaxLength(128), v.regex(new RegExp("^[^\\x00-\\x1f\\x7f-\\x9f]*$", "u"))), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0), v.maxValue(9007199254740991)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CodeGuideBotNames: v.GenericSchema = v.pipe(v.strictObject({ "items": v.pipe(v.array(v.lazy(() => s_CodeGuideBotName)), v.maxLength(20)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ConflictInspection: v.GenericSchema = v.pipe(v.strictObject({ "conflict_ref": v.pipe(v.string(), v.regex(new RegExp("^QQC-[A-Z2-7]{16}$", "u"))), "kind": v.picklist(["onebot","connect"]), "requester_owner": v.string(), "holder_owner": v.string(), "holder_bound": v.boolean(), "holder_revision": v.pipe(v.number(), v.finite(), v.safeInteger()), "created_at": v.pipe(v.string(), v.check(isDateTime)), "expires_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ConnectSettings: v.GenericSchema = v.pipe(v.strictObject({ "enabled": v.boolean(), "available": v.boolean(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_NumberMode: v.GenericSchema = v.picklist(["code","manual"]);
export const s_NumberSettings: v.GenericSchema = v.pipe(v.strictObject({ "number_mode": v.lazy(() => s_NumberMode), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Part: v.GenericSchema = v.pipe(v.strictObject({ "bound": v.boolean(), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(0)), "bound_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "conflict_ref": v.optional(v.pipe(v.string(), v.regex(new RegExp("^QQC-[A-Z2-7]{16}$", "u")))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Status: v.GenericSchema = v.pipe(v.strictObject({ "complete": v.boolean(), "onebot": v.lazy(() => s_Part), "connect": v.lazy(() => s_Part), "qq_number": v.string(), "connect_login": v.optional(v.picklist(["unbound","reauthorize","linked","out_of_sync","unavailable"])), "qq_number_verified": v.boolean(), "number_mode": v.lazy(() => s_NumberMode) }), v.check((val) => Object.keys(val).length <= 1000));

export const qq_bindingSchemas: Record<string, v.GenericSchema> = {
  "BotReplySettings": s_BotReplySettings,
  "BotReplySettingsList": s_BotReplySettingsList,
  "BotReplyTemplateSet": s_BotReplyTemplateSet,
  "BotReplyTemplates": s_BotReplyTemplates,
  "CodeGuideBotName": s_CodeGuideBotName,
  "CodeGuideBotNames": s_CodeGuideBotNames,
  "ConflictInspection": s_ConflictInspection,
  "ConnectSettings": s_ConnectSettings,
  "NumberMode": s_NumberMode,
  "NumberSettings": s_NumberSettings,
  "Part": s_Part,
  "Status": s_Status,
};
