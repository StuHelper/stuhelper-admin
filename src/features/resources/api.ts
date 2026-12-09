import type { components as Resources } from '@stuhelper/sdk/generated/resources';

import { ApiError } from '#/shared/api/errors';
import { type Http, type Query, saveBlob, segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { resourcesSchemas } from '#/shared/api/schemas/resources';

export type Schema = Resources['schemas'];
export type Category = Schema['Category'];
export type Resource = Schema['Resource'];
export type ResourceFile = Schema['File'];
export type Version = Schema['Version'];
export type Field = Schema['Field'];
export type Value = Schema['Value'];
export type Directory = Schema['Directory'];
export type CategoryWrite = Schema['CategoryWrite'];
export type DirectoryWrite = Schema['DirectoryWrite'];
export type Grant = Schema['Grant'];
export type GrantWrite = Schema['GrantWrite'];
export type StateChange = Schema['StateChange'];
export type Coverage = Schema['Coverage'];
export type CoverageRule = Schema['CoverageRule'];

const resources = resourcesSchemas;
const parse = {
  categories: parseSchema<Schema['CategoryPage']>(resources, 'CategoryPage'),
  resource: parseSchema<Resource>(resources, 'Resource'),
  page: parseSchema<Schema['ResourcePage']>(resources, 'ResourcePage'),
  directories: parseSchema<Schema['DirectoryPage']>(resources, 'DirectoryPage'),
  category: parseSchema<Category>(resources, 'Category'),
  coverage: parseSchema<Coverage>(resources, 'Coverage'),
  directory: parseSchema<Directory>(resources, 'Directory'),
  grant: parseSchema<Grant>(resources, 'Grant'),
  grants: parseSchema<Schema['GrantPage']>(resources, 'GrantPage'),
};

export const pageSize = 25;
export const reviewPreviewLimit = 15 * 1024 * 1024;

/** Localized name of a configured category, field or option. */
export function localName(names: Record<string, string>, locale: string) {
  return names[locale] ?? names['zh-CN'] ?? Object.values(names)[0] ?? '';
}

export function attributeText(
  field: Field | undefined,
  value: undefined | Value,
  locale: string,
) {
  if (!value) return '';
  if (value.number !== undefined)
    return new Intl.NumberFormat(locale, { useGrouping: false }).format(
      value.number,
    );
  if (value.option !== undefined)
    return (
      localName(
        field?.options?.find((option) => option.id === value.option)?.names ??
          {},
        locale,
      ) || value.option
    );
  return value.text ?? '';
}

/**
 * Resource administration requests. Writes go through a Mutation by the caller so an
 * unknown outcome is retried only with its original body and key.
 */
export class ResourcesApi {
  constructor(private readonly http: Http) {}

  /** Categories in their configured order; administrators may include disabled ones. */
  async categories(
    signal?: AbortSignal,
    includeDisabled = false,
  ): Promise<Category[]> {
    const items: Category[] = [];
    let after = '';
    for (let page = 0; page < 10; page++) {
      const result = await this.http.json(
        '/api/v1/resources/categories',
        parse.categories,
        {
          query: {
            limit: 100,
            after,
            include_disabled: includeDisabled || undefined,
          },
          signal,
        },
      );
      items.push(...result.items);
      if (!result.next_cursor || result.next_cursor === after) break;
      after = result.next_cursor;
    }
    return items.toSorted((a, b) => a.order - b.order);
  }

  changeState(id: string, body: StateChange, key: string) {
    return this.http.json(
      `/api/v1/resources/items/${segment(id)}/state`,
      parse.resource,
      { method: 'POST', body, key },
    );
  }

  /** Coverage of a billing membership plan; 404 means the plan covers nothing yet. */
  coverage(planID: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/resources/coverage/${segment(planID)}`,
      parse.coverage,
      { signal },
    );
  }

  directories(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/resources/directories', parse.directories, {
      query: { limit: pageSize, ...query },
      signal,
    });
  }

  async downloadReviewFile(
    version: string,
    filename: string,
    size: number,
    signal?: AbortSignal,
    fileVersionID?: string,
  ) {
    const blob = await this.http.blob(
      `/api/v1/resources/review/${segment(version)}/file`,
      size + (4 << 20),
      { signal, query: { file_version_id: fileVersionID } },
    );
    signal?.throwIfAborted();
    saveBlob(blob, filename);
  }

  grants(id: string, query: Query, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/resources/items/${segment(id)}/grants`,
      parse.grants,
      { query: { limit: pageSize, ...query }, signal },
    );
  }

  item(id: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/resources/items/${segment(id)}`,
      parse.resource,
      { signal },
    );
  }

  manage(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/resources/manage', parse.page, {
      query: { limit: pageSize, ...query },
      signal,
    });
  }

  putCategory(id: string, body: CategoryWrite, key: string) {
    return this.http.json(
      `/api/v1/resources/categories/${segment(id)}`,
      parse.category,
      { method: 'PUT', body, key },
    );
  }

  putDirectory(id: string, body: DirectoryWrite, key: string) {
    return this.http.json(
      `/api/v1/resources/directories/${segment(id)}`,
      parse.directory,
      { method: 'PUT', body, key },
    );
  }

  putGrant(id: string, grant: string, body: GrantWrite, key: string) {
    return this.http.json(
      `/api/v1/resources/items/${segment(id)}/grants/${segment(grant)}`,
      parse.grant,
      { method: 'PUT', body, key },
    );
  }

  async reviewFile(
    version: string,
    contentType: string,
    signal?: AbortSignal,
    fileVersionID?: string,
  ) {
    const blob = await this.http.blob(
      `/api/v1/resources/review/${segment(version)}/file`,
      reviewPreviewLimit,
      { query: { preview: 1, file_version_id: fileVersionID }, signal },
    );
    if (blob.type !== contentType) throw new ApiError('incompatible');
    return blob;
  }

  reviewVersion(version: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/resources/review/${segment(version)}`,
      parse.resource,
      { signal, headers: { 'X-StuHelper-Resource-Files': '1' } },
    );
  }

  /** Replace a plan's coverage; the revision read is sent back and a concurrent change is rejected. */
  saveCoverage(body: Coverage, key: string) {
    return this.http.json(
      `/api/v1/resources/coverage/${segment(body.plan_id)}`,
      parse.coverage,
      { method: 'PUT', body, key },
    );
  }
}

export function useResourcesApi() {
  return new ResourcesApi(useHttp());
}
