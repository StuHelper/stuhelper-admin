import type { components } from '@stuhelper/sdk/generated/legal';
import type { Http, RequestOptions } from '#/shared/api/http';
import type { Validator } from '#/shared/api/validate';

import { ApiError } from '#/shared/api/errors';
import { segment } from '#/shared/api/http';
import { isValidWith, parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import {
  LEGAL_DOCUMENT_LOCALES,
  legalParamSchemas,
  legalRevisionSchema,
  legalSchemas,
} from '#/shared/api/schemas/legal';

type Schemas = components['schemas'];

export type AdminDocument = Schemas['AdminDocument'];
export type AdminDocumentMetadata = Schemas['AdminDocumentMetadata'];
export type AdminDocumentPage = Schemas['AdminDocumentPage'];
export type CreateDraft = Schemas['CreateDraft'];
export type CreateVariable = Schemas['CreateVariable'];
export type DraftContent = Schemas['DraftContent'];
export type DocumentLocale = Schemas['DocumentLocale'];
export type Preview = Schemas['Preview'];
export type PublishDocument = Schemas['PublishDocument'];
export type PublicDocument = Schemas['PublicDocument'];
export type ValidationIssue = Schemas['ValidationIssue'];
export type Variable = Schemas['Variable'];
export type VariableContent = Schemas['VariableContent'];
export type VariablePage = Schemas['VariablePage'];

const schemas = legalSchemas;
export const documentLocales: DocumentLocale[] = [...LEGAL_DOCUMENT_LOCALES];
export const defaultDocumentLocale: DocumentLocale = 'zh-CN';
const parse = {
  issues: parseSchema<ValidationIssue[]>(schemas, 'ValidationIssue', true),
  current: parseSchema<PublicDocument>(schemas, 'PublicDocument'),
  document: parseSchema<AdminDocument>(schemas, 'AdminDocument'),
  documents: parseSchema<AdminDocumentPage>(schemas, 'AdminDocumentPage'),
  preview: parseSchema<Preview>(schemas, 'Preview'),
  publication: parseSchema<Schemas['PublicationPreview']>(schemas, 'PublicationPreview'),
  variable: parseSchema<Variable>(schemas, 'Variable'),
  variables: parseSchema<VariablePage>(schemas, 'VariablePage'),
};

const documentsPath = '/api/v1/admin/legal/documents';
const variablesPath = '/api/v1/admin/legal/variables';

function checkInput(input: unknown, schema: Parameters<typeof isValidWith>[0] | undefined) {
  if (!schema || !isValidWith(schema, input)) throw new ApiError('invalid_input');
}

function pathSegment(value: string, name: 'Slug' | 'VariableKey' | 'Version') {
  checkInput(value, legalParamSchemas[name]);
  return segment(value);
}

const versionsPath = (slug: string) =>
  `${documentsPath}/${pathSegment(slug, 'Slug')}/versions`;
const versionPath = (slug: string, version: string) =>
  `${versionsPath(slug)}/${pathSegment(version, 'Version')}`;
const variablePath = (key: string) =>
  `${variablesPath}/${pathSegment(key, 'VariableKey')}`;

function pageOptions(offset: number, limit: number, signal?: AbortSignal) {
  checkInput(offset, legalParamSchemas.Offset);
  checkInput(limit, legalParamSchemas.Limit);
  return { query: { limit, offset }, signal };
}

function writeOptions(
  method: 'DELETE' | 'POST' | 'PUT',
  key: string,
): RequestOptions {
  checkInput(key, legalParamSchemas.IdempotencyKey);
  return { method, key };
}

function revisionOptions(
  method: 'DELETE' | 'POST' | 'PUT',
  key: string,
  revision: number,
): RequestOptions {
  // If-Match carries a quoted decimal. Refuse imprecise JavaScript numbers.
  checkInput(revision, legalRevisionSchema);
  return {
    ...writeOptions(method, key),
    headers: { 'If-Match': `"${revision}"` },
  };
}

export function validationIssues(error: unknown): ValidationIssue[] {
  if (
    !(error instanceof ApiError) ||
    error.status !== 422 ||
    error.code !== 'validation_failed' ||
    !error.details?.issues
  ) {
    return [];
  }
  try {
    return parse.issues(error.details.issues);
  } catch {
    return [];
  }
}

export class LegalApi {
  constructor(private readonly http: Http) {}

  archiveVersion(slug: string, version: string, revision: number, key: string) {
    return this.http.json(
      `${versionPath(slug, version)}/archive`,
      parse.document,
      revisionOptions('POST', key, revision),
    );
  }

  createDraft(slug: string, body: CreateDraft, key: string) {
    checkInput(body, schemas.CreateDraft);
    return this.http.json(versionsPath(slug), parse.document, {
      ...writeOptions('POST', key),
      body,
    });
  }

  createVariable(body: CreateVariable, key: string) {
    checkInput(body, schemas.CreateVariable);
    return this.http.json(variablesPath, parse.variable, {
      ...writeOptions('POST', key),
      body,
    });
  }

  deleteDraft(slug: string, version: string, revision: number, key: string) {
    return this.remove(versionPath(slug, version), revision, key);
  }

  deleteVariable(variable: string, revision: number, key: string) {
    return this.remove(variablePath(variable), revision, key);
  }

  getCurrentDocument(slug: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/legal/documents/${pathSegment(slug, 'Slug')}`,
      parse.current,
      { signal },
    );
  }

  getVariable(key: string, signal?: AbortSignal) {
    return this.http.json(variablePath(key), parse.variable, { signal });
  }

  getVersion(slug: string, version: string, signal?: AbortSignal, locale = defaultDocumentLocale) {
    return this.http.json(versionPath(slug, version), parse.document, {
      query: locale === defaultDocumentLocale ? undefined : { locale },
      signal,
    });
  }

  listDocuments(offset = 0, signal?: AbortSignal, limit = 20) {
    return this.http.json(
      documentsPath,
      parse.documents,
      pageOptions(offset, limit, signal),
    );
  }

  listVariables(offset = 0, signal?: AbortSignal, limit = 20) {
    return this.http.json(
      variablesPath,
      parse.variables,
      pageOptions(offset, limit, signal),
    );
  }

  listVersions(slug: string, offset = 0, signal?: AbortSignal, limit = 20) {
    return this.http.json(
      versionsPath(slug),
      parse.documents,
      pageOptions(offset, limit, signal),
    );
  }

  async previewPublication(slug: string, version: string, signal?: AbortSignal) {
    const value = await this.readPreview(
      `${versionPath(slug, version)}/publication-preview`,
      parse.publication,
      { signal, maxJsonBytes: 16 * 1024 * 1024 },
    );
    if (new Set(value.locales.map(item => item.locale)).size !== documentLocales.length) {
      throw new ApiError('incompatible');
    }
    return value;
  }

  previewVersion(
    slug: string,
    version: string,
    body?: DraftContent,
    signal?: AbortSignal,
    locale = defaultDocumentLocale,
  ) {
    if (body !== undefined) checkInput(body, schemas.DraftContent);
    return this.readPreview(`${versionPath(slug, version)}/preview`, parse.preview, {
      body,
      query: locale === defaultDocumentLocale ? undefined : { locale },
      signal,
    });
  }

  publishVersion(slug: string, version: string, revision: number, body: PublishDocument, key: string) {
    checkInput(body, schemas.PublishDocument);
    return this.http.json(
      `${versionPath(slug, version)}/publish`,
      parse.document,
      {
        ...revisionOptions('POST', key, revision),
        body,
      },
    );
  }

  updateDraft(
    slug: string,
    version: string,
    revision: number,
    body: DraftContent,
    key: string,
    locale = defaultDocumentLocale,
  ) {
    checkInput(body, schemas.DraftContent);
    return this.http.json(versionPath(slug, version), parse.document, {
      ...revisionOptions('PUT', key, revision),
      body,
      query: locale === defaultDocumentLocale ? undefined : { locale },
    });
  }

  updateVariable(
    variable: string,
    revision: number,
    body: VariableContent,
    key: string,
  ) {
    checkInput(body, schemas.VariableContent);
    return this.http.json(variablePath(variable), parse.variable, {
      ...revisionOptions('PUT', key, revision),
      body,
    });
  }

  private async readPreview<T>(path: string, parseResponse: Validator<T>, options: RequestOptions) {
    try {
      return await this.http.json(path, parseResponse, { ...options, method: 'POST' });
    } catch (error) {
      // The preview POST renders without changing the document.
      if (error instanceof ApiError && error.uncertain) {
        throw new ApiError(
          error.code,
          false,
          error.status,
          error.operationId,
          error.retryAfter,
          error.retryAt,
          error.details,
        );
      }
      throw error;
    }
  }

  private async remove(
    path: string,
    revision: number,
    key: string,
  ): Promise<true> {
    const response = await this.http.send(
      path,
      revisionOptions('DELETE', key, revision),
    );
    if (response.status !== 204)
      throw new ApiError('incompatible', true, response.status);
    return true;
  }
}

export function useLegalApi() {
  return new LegalApi(useHttp());
}
