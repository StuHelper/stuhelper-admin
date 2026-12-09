/* Static Valibot schemas aligned with @stuhelper/sdk (legal) */
import * as v from "valibot";
import { codePointMaxLength, codePointMinLength, hasUniqueItems, isCalendarDate, isDateTime } from "../validate";

export const LEGAL_DOCUMENT_LOCALES = ["zh-CN","en-US","fr-FR","ru-RU","ja-JP","ko-KR","es-ES","ar-EG"] as const;
export const legalRevisionSchema: v.GenericSchema = v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1));

export const s_Actor: v.GenericSchema = v.pipe(v.looseObject({ "issuer": v.string(), "subject": v.string() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminDocument: v.GenericSchema = v.pipe(v.looseObject({ "slug": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", "u"))), "title": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "status": v.lazy(() => s_DocumentStatus), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "effective_date": v.optional(v.pipe(v.string(), v.check(isCalendarDate))), "published_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "published_by": v.optional(v.lazy(() => s_Actor)), "digest": v.optional(v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u")))), "changed_variables": v.pipe(v.array(v.string()), v.maxLength(1000)), "markdown": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(131072)), "html": v.optional(v.lazy(() => s_RenderedHTML)), "kind": v.lazy(() => s_DocumentKind), "locale": v.lazy(() => s_DocumentLocale), "available_locales": v.pipe(v.array(v.lazy(() => s_DocumentLocale)), v.minLength(1), v.maxLength(8), v.check(hasUniqueItems)), "require_reread": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminDocumentMetadata: v.GenericSchema = v.pipe(v.looseObject({ "slug": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", "u"))), "title": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "status": v.lazy(() => s_DocumentStatus), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "effective_date": v.optional(v.pipe(v.string(), v.check(isCalendarDate))), "published_at": v.optional(v.pipe(v.string(), v.check(isDateTime))), "published_by": v.optional(v.lazy(() => s_Actor)), "digest": v.optional(v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u")))), "changed_variables": v.pipe(v.array(v.string()), v.maxLength(1000)), "kind": v.lazy(() => s_DocumentKind), "locale": v.lazy(() => s_DocumentLocale), "available_locales": v.pipe(v.array(v.lazy(() => s_DocumentLocale)), v.minLength(1), v.maxLength(8), v.check(hasUniqueItems)), "require_reread": v.boolean() }), v.check((val) => Object.keys(val).length <= 1000));
export const s_AdminDocumentPage: v.GenericSchema = v.pipe(v.looseObject({ "items": v.pipe(v.array(v.lazy(() => s_AdminDocumentMetadata)), v.maxLength(1000)), "next_offset": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(0))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ConfirmReading: v.GenericSchema = v.pipe(v.strictObject({ "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "locale": v.lazy(() => s_DocumentLocale), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "scrolled_to_end": v.literal(true) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CreateDraft: v.GenericSchema = v.pipe(v.strictObject({ "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "title": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "markdown": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(131072)), "effective_date": v.optional(v.nullable(v.pipe(v.string(), v.check(isCalendarDate)))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_CreateVariable: v.GenericSchema = v.pipe(v.strictObject({ "key": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9_]{0,63}$", "u"))), "description": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(512)), "value": v.pipe(v.string(), codePointMinLength(0), codePointMaxLength(4096)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_DocumentKind: v.GenericSchema = v.picklist(["legal","help"]);
export const s_DocumentLocale: v.GenericSchema = v.picklist(["zh-CN","en-US","fr-FR","ru-RU","ja-JP","ko-KR","es-ES","ar-EG"]);
export const s_DocumentStatus: v.GenericSchema = v.picklist(["draft","published","archived"]);
export const s_DraftContent: v.GenericSchema = v.pipe(v.strictObject({ "title": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(256)), "markdown": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(131072)), "effective_date": v.optional(v.nullable(v.pipe(v.string(), v.check(isCalendarDate)))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Error: v.GenericSchema = v.pipe(v.looseObject({ "code": v.string(), "issues": v.optional(v.pipe(v.array(v.lazy(() => s_ValidationIssue)), v.maxLength(1000))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Preview: v.GenericSchema = v.pipe(v.looseObject({ "title": v.string(), "html": v.lazy(() => s_RenderedHTML), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "locale": v.lazy(() => s_DocumentLocale) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PublicDocument: v.GenericSchema = v.pipe(v.looseObject({ "slug": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", "u"))), "title": v.string(), "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "effective_date": v.pipe(v.string(), v.check(isCalendarDate)), "published_at": v.pipe(v.string(), v.check(isDateTime)), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "html": v.lazy(() => s_RenderedHTML), "kind": v.lazy(() => s_DocumentKind), "locale": v.lazy(() => s_DocumentLocale), "available_locales": v.pipe(v.array(v.lazy(() => s_DocumentLocale)), v.minLength(1), v.maxLength(8), v.check(hasUniqueItems)), "authoritative_locale": v.optional(v.picklist(["zh-CN"])) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PublicDocumentMetadata: v.GenericSchema = v.pipe(v.looseObject({ "slug": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", "u"))), "title": v.string(), "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "effective_date": v.pipe(v.string(), v.check(isCalendarDate)), "published_at": v.pipe(v.string(), v.check(isDateTime)), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "kind": v.lazy(() => s_DocumentKind), "locale": v.lazy(() => s_DocumentLocale), "available_locales": v.pipe(v.array(v.lazy(() => s_DocumentLocale)), v.minLength(1), v.maxLength(8), v.check(hasUniqueItems)), "authoritative_locale": v.optional(v.picklist(["zh-CN"])) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PublicDocumentPage: v.GenericSchema = v.pipe(v.looseObject({ "items": v.pipe(v.array(v.lazy(() => s_PublicDocumentMetadata)), v.maxLength(1000)), "next_offset": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(0))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PublicationPreview: v.GenericSchema = v.pipe(v.looseObject({ "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "effective_date": v.pipe(v.string(), v.check(isCalendarDate)), "publication_digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "locales": v.pipe(v.array(v.lazy(() => s_Preview)), v.minLength(8), v.maxLength(8)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_PublishDocument: v.GenericSchema = v.pipe(v.strictObject({ "require_reread": v.boolean(), "publication_digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingAttempt: v.GenericSchema = v.pipe(v.looseObject({ "document": v.lazy(() => s_PublicDocument), "available_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingConfirmation: v.GenericSchema = v.pipe(v.looseObject({ "version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))), "locale": v.lazy(() => s_DocumentLocale), "digest": v.pipe(v.string(), v.regex(new RegExp("^[a-f0-9]{64}$", "u"))), "slug": v.string(), "confirmed_at": v.pipe(v.string(), v.check(isDateTime)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_ReadingConfirmationStatus: v.GenericSchema = v.pipe(v.looseObject({ "required": v.boolean(), "document": v.optional(v.lazy(() => s_PublicDocument)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_RenderedHTML: v.GenericSchema = v.string();
export const s_ValidationIssue: v.GenericSchema = v.pipe(v.looseObject({ "code": v.string(), "key": v.optional(v.string()), "locale": v.optional(v.lazy(() => s_DocumentLocale)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_Variable: v.GenericSchema = v.pipe(v.looseObject({ "key": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9_]{0,63}$", "u"))), "description": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(512)), "value": v.pipe(v.string(), codePointMinLength(0), codePointMaxLength(4096)), "revision": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(1)), "updated_at": v.pipe(v.string(), v.check(isDateTime)), "updated_by": v.lazy(() => s_Actor) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_VariableContent: v.GenericSchema = v.pipe(v.strictObject({ "description": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(512)), "value": v.pipe(v.string(), codePointMinLength(0), codePointMaxLength(4096)) }), v.check((val) => Object.keys(val).length <= 1000));
export const s_VariablePage: v.GenericSchema = v.pipe(v.looseObject({ "items": v.pipe(v.array(v.lazy(() => s_Variable)), v.maxLength(1000)), "next_offset": v.optional(v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(0))) }), v.check((val) => Object.keys(val).length <= 1000));

export const legalSchemas: Record<string, v.GenericSchema> = {
  "Actor": s_Actor,
  "AdminDocument": s_AdminDocument,
  "AdminDocumentMetadata": s_AdminDocumentMetadata,
  "AdminDocumentPage": s_AdminDocumentPage,
  "ConfirmReading": s_ConfirmReading,
  "CreateDraft": s_CreateDraft,
  "CreateVariable": s_CreateVariable,
  "DocumentKind": s_DocumentKind,
  "DocumentLocale": s_DocumentLocale,
  "DocumentStatus": s_DocumentStatus,
  "DraftContent": s_DraftContent,
  "Error": s_Error,
  "Preview": s_Preview,
  "PublicDocument": s_PublicDocument,
  "PublicDocumentMetadata": s_PublicDocumentMetadata,
  "PublicDocumentPage": s_PublicDocumentPage,
  "PublicationPreview": s_PublicationPreview,
  "PublishDocument": s_PublishDocument,
  "ReadingAttempt": s_ReadingAttempt,
  "ReadingConfirmation": s_ReadingConfirmation,
  "ReadingConfirmationStatus": s_ReadingConfirmationStatus,
  "RenderedHTML": s_RenderedHTML,
  "ValidationIssue": s_ValidationIssue,
  "Variable": s_Variable,
  "VariableContent": s_VariableContent,
  "VariablePage": s_VariablePage,
};

export const legalParamSchemas: Record<string, v.GenericSchema> = {
  "AcceptLanguage": v.string(),
  "Csrf": v.pipe(v.string(), codePointMinLength(1)),
  "DocumentLocale": v.lazy(() => s_DocumentLocale),
  "ExpectedRevision": v.pipe(v.string(), v.regex(new RegExp("^\"[1-9][0-9]{0,18}\"$", "u"))),
  "IdempotencyKey": v.pipe(v.string(), codePointMinLength(1), codePointMaxLength(128), v.regex(new RegExp("^[A-Za-z0-9._:-]{1,128}$", "u"))),
  "Limit": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(1), v.maxValue(100)),
  "Offset": v.pipe(v.number(), v.finite(), v.safeInteger(), v.minValue(-2147483648), v.maxValue(2147483647), v.minValue(0), v.maxValue(2147483647)),
  "Slug": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", "u"))),
  "VariableKey": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[a-z][a-z0-9_]{0,63}$", "u"))),
  "Version": v.pipe(v.string(), codePointMaxLength(64), v.regex(new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "u"))),
};
