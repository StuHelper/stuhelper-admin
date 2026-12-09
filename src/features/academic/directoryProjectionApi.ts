import type { components as Catalog } from '@stuhelper/sdk/generated/catalog';
import type { Http } from '#/shared/api/http';

import { segment } from '#/shared/api/http';
import { isValidWith, parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { catalogSchemas } from '#/shared/api/schemas/catalog';

type Schemas = Catalog['schemas'];
type DirectoryPolicy = Schemas['DirectoryPolicy'];
export type DirectoryProjectionRebuild = Schemas['DirectoryProjectionRebuildInput'];
export type DirectoryProjectionRun = Schemas['ProjectionRebuildRun'];
export type DirectoryProjectionStatus = Schemas['DirectoryProjectionStatus'];

type DirectoryDraft = {
  category_aliases: Schemas['CategoryAlias'][];
  cutoff_season: DirectoryPolicy['cutoff_season'];
  cutoff_year: null | number;
  excluded_category_names: string[];
  excluded_course_names: string[];
  hidden_category_names: string[];
  sports?: Schemas['SportsDirectoryPolicy'] & { course_names: string[] };
};

const schemas = catalogSchemas;
const parseStatus = parseSchema<DirectoryProjectionStatus>(schemas, 'DirectoryProjectionStatus');
const parseRun = parseSchema<DirectoryProjectionRun>(schemas, 'ProjectionRebuildRun');

function path(school: string) {
  return `/api/v1/catalog/admin/schools/${segment(school)}/directory-projection`;
}

export class DirectoryProjectionApi {
  constructor(private readonly http: Http) {}

  publish(school: string, body: DirectoryProjectionRebuild, key: string) {
    return this.http.json(path(school), parseRun, { body, key, method: 'POST' });
  }

  read(school: string, signal?: AbortSignal) {
    return this.http.json(path(school), parseStatus, { signal });
  }
}

export function useDirectoryProjection() {
  return new DirectoryProjectionApi(useHttp());
}

export function directoryPolicyDraft(policy?: DirectoryPolicy): DirectoryDraft {
  return {
    category_aliases: (policy?.category_aliases ?? []).map((alias) => ({ ...alias })),
    cutoff_season: policy?.cutoff_season ?? 'autumn',
    cutoff_year: policy?.cutoff_year ?? 2023,
    excluded_category_names: [...(policy?.excluded_category_names ?? [])],
    excluded_course_names: [...(policy?.excluded_course_names ?? [])],
    hidden_category_names: [...(policy?.hidden_category_names ?? [])],
    sports: policy?.sports ? {
      category_name: policy.sports.category_name,
      course_names: [...(policy.sports.course_names ?? [])],
      projects: policy.sports.projects.map((project) => ({ ...project, source_codes: [...project.source_codes] })),
    } : undefined,
  };
}

function cleanNames(names: string[]) {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))];
}

export function buildDirectoryPolicy(draft: DirectoryDraft): DirectoryPolicy | undefined {
  const { category_aliases, cutoff_season, cutoff_year, sports } = draft;
  if (cutoff_year === null || cutoff_year < 2023 || (cutoff_year === 2023 && cutoff_season !== 'autumn'))
    return undefined;
  const courseNames = cleanNames(draft.excluded_course_names);
  const categoryNames = cleanNames(draft.excluded_category_names);
  const hiddenCategoryNames = cleanNames(draft.hidden_category_names);
  const sportsCourseNames = cleanNames(sports?.course_names ?? []);
  const policy: DirectoryPolicy = {
    cutoff_season,
    cutoff_year,
    ...(courseNames.length > 0 && { excluded_course_names: courseNames }),
    ...(categoryNames.length > 0 && { excluded_category_names: categoryNames }),
    ...(hiddenCategoryNames.length > 0 && { hidden_category_names: hiddenCategoryNames }),
    ...(category_aliases.length > 0 && {
      category_aliases: category_aliases.map(({ from, retire_source, to }) => ({
        from: from.trim(), to: to.trim(), ...(retire_source && { retire_source }),
      })),
    }),
    ...(sports && {
      sports: {
        category_name: sports.category_name.trim(),
        ...(sportsCourseNames.length > 0 && { course_names: sportsCourseNames }),
        projects: sports.projects.map(({ key, name, source_codes }) => ({
          key, name: name.trim(), source_codes: cleanNames(source_codes),
        })),
      },
    }),
  };
  if (sports?.projects.length === 0 || !schemas.DirectoryPolicy || !isValidWith(schemas.DirectoryPolicy, policy))
    return undefined;
  return policy;
}
