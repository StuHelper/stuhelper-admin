import type { components } from '@stuhelper/sdk/generated/catalog';

import { segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';

import { catalogSchemas } from '#/shared/api/schemas/catalog';

export type CatalogSchemas = components['schemas'];

export function teacherSitesPath(school: string) {
  return `/api/v1/catalog/admin/schools/${segment(school)}/teacher-sites`;
}

export function parseCatalog<K extends keyof CatalogSchemas>(name: K) {
  return parseSchema<CatalogSchemas[K]>(catalogSchemas, name);
}
