import type { components as Catalog } from '@stuhelper/sdk/generated/catalog';
import type { components as Community } from '@stuhelper/sdk/generated/community';
import type { components as Moderation } from '@stuhelper/sdk/generated/moderation';
import type { components as Reviews } from '@stuhelper/sdk/generated/reviews';
import type { Http, Query } from '#/shared/api/http';

import { communityMediaUrl } from '@stuhelper/sdk/community';

import { ApiError } from '#/shared/api/errors';
import { segment } from '#/shared/api/http';
import { isValidWith, parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { catalogSchemas } from '#/shared/api/schemas/catalog';
import { communitySchemas } from '#/shared/api/schemas/community';
import { moderationSchemas } from '#/shared/api/schemas/moderation';
import { reviewsSchemas } from '#/shared/api/schemas/reviews';

export type CatalogObject = Catalog['schemas']['Object'];
export type ObjectSummary = Catalog['schemas']['Summary'];
export type Correction = Catalog['schemas']['Correction'];
export type MergeInput = Catalog['schemas']['MergeInput'];
export type MergePreview = Catalog['schemas']['MergePreview'];
export type ObjectState = Catalog['schemas']['ObjectState'];
export type CatalogImport = Catalog['schemas']['Import'];
export type Timetable = Catalog['schemas']['Timetable'];
export type ImportPreview = Catalog['schemas']['ImportPreview'];
export type ImportResult = Catalog['schemas']['ImportResult'];
export type TeacherRefreshStatus = Catalog['schemas']['TeacherRefreshStatus'];
export type TeacherRefreshRun = Catalog['schemas']['TeacherRefreshRun'];
export type UnmatchedTeacherSite = Catalog['schemas']['UnmatchedTeacherSite'];
export type UnmatchedTeacherSitePage = Catalog['schemas']['UnmatchedTeacherSitePage'];
export type AdminEntry = Reviews['schemas']['AdminEntry'];
export type CommunityAdminEntry = Community['schemas']['AdminEntry'];
export type Presentation = Reviews['schemas']['Presentation'];
export type PresentationView = Reviews['schemas']['PresentationView'];
export type AttributionPreview = Reviews['schemas']['AttributionPreview'];
export type Task = Moderation['schemas']['TaskView'];
export type QueueSummary = Moderation['schemas']['QueueSummary'];
export type Decision = Moderation['schemas']['Decision'];
export type DecisionInput = Moderation['schemas']['DecisionInput'];
export type Policy = Moderation['schemas']['Policy'];
export type PolicyPreviewInput = Moderation['schemas']['PolicyPreviewInput'];
export type PolicyView = Moderation['schemas']['PolicyView'];
export type BatchRequest = Moderation['schemas']['BatchRequest'];
export type BatchPreview = Moderation['schemas']['BatchPreview'];
export type Submission = Moderation['schemas']['ReviewSubmission'];

const catalog = catalogSchemas;
const community = communitySchemas;
const reviews = reviewsSchemas;
const moderation = moderationSchemas;
// Object kinds the public catalog no longer returns to ordinary readers.
const hiddenKinds = new Set(['assignment', 'class', 'schedule', 'term_course']);
const importMaxItems = 50_000;
const importMaxBytes = 16 * 1024 * 1024;

const parse = {
  object: parseSchema<CatalogObject>(catalog, 'Object'),
  page: parseSchema<Catalog['schemas']['Page']>(catalog, 'Page'),
  summary: parseSchema<ObjectSummary>(catalog, 'Summary'),
  lookup: parseSchema<Catalog['schemas']['Lookup']>(catalog, 'Lookup'),
  mergePreview: parseSchema<MergePreview>(catalog, 'MergePreview'),
  importPreview: parseSchema<ImportPreview>(catalog, 'ImportPreview', false, {
    maxItems: importMaxItems,
  }),
  importResult: parseSchema<ImportResult>(catalog, 'ImportResult'),
  timetable: parseSchema<Timetable>(catalog, 'Timetable'),
  refreshStatus: parseSchema<TeacherRefreshStatus>(catalog, 'TeacherRefreshStatus'),
  refreshRun: parseSchema<TeacherRefreshRun>(catalog, 'TeacherRefreshRun'),
  unmatched: parseSchema<UnmatchedTeacherSitePage>(catalog, 'UnmatchedTeacherSitePage'),
  entry: parseSchema<AdminEntry>(reviews, 'AdminEntry'),
  communityAdminEntry: parseSchema<CommunityAdminEntry>(community, 'AdminEntry'),
  entries: parseSchema<AdminEntry[]>(reviews, 'AdminEntry', true),
  entryPage: parseSchema<Reviews['schemas']['AdminPage']>(reviews, 'AdminPage'),
  presentation: parseSchema<PresentationView>(reviews, 'PresentationView'),
  attribution: parseSchema<AttributionPreview>(reviews, 'AttributionPreview'),
  task: parseSchema<Task>(moderation, 'TaskView'),
  tasks: parseSchema<Task[]>(moderation, 'TaskView', true),
  taskPage: parseSchema<Moderation['schemas']['TaskPage']>(moderation, 'TaskPage'),
  policyPreview: parseSchema<Moderation['schemas']['PolicyPreview']>(moderation, 'PolicyPreview'),
  teacherComplaintTarget: parseSchema<Moderation['schemas']['TeacherHomepageComplaintTarget']>(
    moderation,
    'TeacherHomepageComplaintTarget',
  ),
  queueSummary: parseSchema<QueueSummary>(moderation, 'QueueSummary'),
  policy: parseSchema<PolicyView>(moderation, 'PolicyView'),
  saved: parseSchema<Moderation['schemas']['Saved']>(moderation, 'Saved'),
  batch: parseSchema<BatchPreview>(moderation, 'BatchPreview'),
};

export const pageSize = 20;
export const dimensions = [
  'recommendation',
  'quality',
  'difficulty',
  'workload',
  'grading',
] as const;

/** Validate an administrator-supplied import file against the provider schema before sending it. */
export function parseCatalogImport(text: string): CatalogImport {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ApiError('invalid_input');
  }
  if (!catalog.Import || !isValidWith(catalog.Import, value))
    throw new ApiError('invalid_input');
  // The value matched the provider's Import schema above.
  return value as CatalogImport;
}

/**
 * Administration requests for the catalog, review content and moderation.
 * The server checks the administrator's school scope on every request.
 */
export class AcademicAdminApi {
  constructor(private readonly http: Http) {}

  adminCommunityEntry(id: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/community/admin/entries/${segment(id)}`,
      parse.communityAdminEntry,
      { signal },
    );
  }

  communityMedia(refId: string, signal?: AbortSignal) {
    return this.http.blob(communityMediaUrl(refId), 16 * 1024 * 1024, { signal });
  }

  applyBatch(body: BatchRequest, key: string) {
    return this.http.json('/api/v1/moderation/tasks/batch', parse.batch, {
      method: 'POST',
      body,
      key,
    });
  }

  confirmImport(body: CatalogImport, key: string) {
    return this.http.json(
      '/api/v1/catalog/imports/confirm',
      parse.importResult,
      { method: 'POST', body, key, timeout: 60_000, maxJsonBytes: importMaxBytes },
    );
  }

  correct(id: string, body: Correction, key: string) {
    return this.http.json(
      `/api/v1/catalog/objects/${segment(id)}`,
      parse.object,
      { method: 'PATCH', body, key },
    );
  }

  decide(
    id: string,
    body: Moderation['schemas']['Decide'],
    key: string,
  ) {
    return this.http.json(
      `/api/v1/moderation/tasks/${segment(id)}/decisions`,
      parse.task,
      { method: 'POST', body, key },
    );
  }

  entries(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/reviews/admin/entries', parse.entryPage, {
      query,
      signal,
    });
  }

  entry(id: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/reviews/admin/entries/${segment(id)}`,
      parse.entry,
      { query: { include_appends: true, include_moderation_details: true }, signal },
    );
  }

  history(id: string, query: Query, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/reviews/admin/entries/${segment(id)}/history`,
      parse.entries,
      { query, signal },
    );
  }

  async lookup(
    ids: (string | undefined)[],
    signal?: AbortSignal,
    admin = false,
  ): Promise<Map<string, CatalogObject>> {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    const names = new Map<string, CatalogObject>();
    for (let start = 0; start < unique.length; start += 100) {
      const result = await this.http.json(
        admin ? '/api/v1/catalog/admin/objects/lookup' : '/api/v1/catalog/objects/lookup',
        parse.lookup,
        { query: { ids: unique.slice(start, start + 100).join(',') }, signal },
      );
      for (const item of result.items) names.set(item.id, item);
    }
    return names;
  }

  merge(id: string, body: MergeInput, key: string) {
    return this.http.json(
      `/api/v1/catalog/objects/${segment(id)}/merge`,
      parse.object,
      { method: 'POST', body, key },
    );
  }

  object(id: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/catalog/admin/objects/${segment(id)}`,
      parse.object,
      { signal },
    );
  }

  /**
   * Object lists. Offerings, teaching classes, assignments and schedules are hidden from the
   * public catalog, so those kinds and filters, and any maintenance list (`admin`), read the
   * maintenance endpoint, which requires catalog maintenance permission for `school_id`.
   */
  objects(query: Query, signal?: AbortSignal, admin = false) {
    const hidden =
      hiddenKinds.has(String(query.kind ?? '')) ||
      !!query.term_course_id ||
      !!query.class_id;
    const path =
      (admin || hidden) && query.school_id
        ? '/api/v1/catalog/admin/objects'
        : '/api/v1/catalog/objects';
    return this.http.json(path, parse.page, { query, signal });
  }

  /** Every option for a selector, at most ten pages. */
  async options(
    query: Query,
    signal?: AbortSignal,
    admin = false,
  ): Promise<CatalogObject[]> {
    const items: CatalogObject[] = [];
    let after = '';
    for (let page = 0; page < 10; page++) {
      const result = await this.objects(
        { ...query, limit: 100, after },
        signal,
        admin,
      );
      items.push(...result.items);
      if (!result.next) return items;
      if (result.next === after) throw new ApiError('incompatible');
      after = result.next;
    }
    throw new ApiError('capacity_exceeded');
  }

  policy(query: { kind: string; school_id: string }, signal?: AbortSignal) {
    return this.http.json('/api/v1/moderation/policies', parse.policy, {
      query,
      signal,
    });
  }

  presentation(school: string, signal?: AbortSignal) {
    return this.http.json(
      '/api/v1/reviews/admin/presentation',
      parse.presentation,
      { query: { school_id: school }, signal },
    );
  }

  previewAttribution(id: string, body: Reviews['schemas']['AttributionInput'], key: string) {
    return this.http.json(
      `/api/v1/reviews/admin/entries/${segment(id)}/attribution`,
      parse.attribution,
      { method: 'POST', body, key },
    );
  }

  previewBatch(body: Moderation['schemas']['BatchPreviewRequest'], key: string, signal?: AbortSignal) {
    return this.http.json(
      '/api/v1/moderation/tasks/batch-preview',
      parse.batch,
      { method: 'POST', body, key, signal },
    );
  }

  previewImport(body: CatalogImport, key: string) {
    return this.http.json(
      '/api/v1/catalog/imports/preview',
      parse.importPreview,
      { method: 'POST', body, key, timeout: 60_000, maxJsonBytes: importMaxBytes },
    );
  }

  previewMerge(id: string, body: MergeInput, key: string) {
    return this.http.json(
      `/api/v1/catalog/objects/${segment(id)}/merge-preview`,
      parse.mergePreview,
      { method: 'POST', body, key },
    );
  }

  previewPolicy(body: PolicyPreviewInput, signal?: AbortSignal) {
    return this.http.json('/api/v1/moderation/policies/preview', parse.policyPreview, { method: 'POST', body, signal });
  }

  /** The school's open-task counts, including waiting tasks per violation category. */
  queueSummary(school: string, signal?: AbortSignal) {
    return this.http.json('/api/v1/moderation/tasks/summary', parse.queueSummary, {
      query: { school_id: school, include_teacher_homepage: true },
      signal,
    });
  }

  retryTask(id: string, body: { revision: number }, key: string) {
    return this.http.json(
      `/api/v1/moderation/tasks/${segment(id)}/retry`,
      parse.task,
      { method: 'POST', body, key },
    );
  }

  savePolicy(body: Policy, key: string) {
    return this.http.json('/api/v1/moderation/policies', parse.saved, {
      method: 'PUT',
      body,
      key,
    });
  }

  savePresentation(body: Presentation, key: string) {
    return this.http.json(
      '/api/v1/reviews/admin/presentation',
      parse.presentation,
      { method: 'PUT', body, key },
    );
  }

  /** Revision 0 creates; later writes send the current revision and fail with conflict when it moved. */
  saveTimetable(body: Timetable, key: string) {
    return this.http.json(`/api/v1/catalog/admin/schools/${segment(body.school_id)}/terms/${segment(body.term_id)}/timetable`, parse.timetable, { method: 'PUT', body, key });
  }

  setState(id: string, body: ObjectState, key: string) {
    return this.http.json(
      `/api/v1/catalog/objects/${segment(id)}/state`,
      parse.object,
      { method: 'POST', body, key },
    );
  }

  /** Start one refresh. The server runs at most one at a time and answers 409 while one runs. */
  startTeacherRefresh(
    school: string,
    body: { mode: 'full' | 'incremental' },
    key: string,
  ) {
    return this.http.json(
      `/api/v1/catalog/admin/schools/${segment(school)}/teacher-sites/refresh`,
      parse.refreshRun,
      { method: 'POST', body, key },
    );
  }

  submitTask(body: Submission, key: string) {
    return this.http.json('/api/v1/moderation/tasks', parse.task, {
      method: 'POST',
      body,
      key,
    });
  }

  /** The full maintenance summary, including the offering count hidden from the public catalog. */
  summary(id: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/catalog/admin/objects/${segment(id)}/summary`,
      parse.summary,
      { signal },
    );
  }

  task(id: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/moderation/tasks/${segment(id)}`,
      parse.task,
      { signal },
    );
  }

  taskPage(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/moderation/tasks/page', parse.taskPage, {
      query: { admin: true, ...query },
      signal,
    });
  }

  tasks(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/moderation/tasks', parse.tasks, {
      query: { admin: true, ...query },
      signal,
    });
  }

  teacherComplaintTarget(teacherId: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/moderation/teacher-homepage-complaints/${segment(teacherId)}/target`,
      parse.teacherComplaintTarget,
      { signal },
    );
  }

  /** Latest teacher homepage refresh and the current teacher mark counts. */
  teacherRefresh(school: string, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/catalog/admin/schools/${segment(school)}/teacher-sites/refresh`,
      parse.refreshStatus,
      { signal },
    );
  }

  /** Period times of one school term. Resolves undefined when none is configured yet. */
  async timetable(school: string, term: string, signal?: AbortSignal) {
    try {
      return await this.http.json(`/api/v1/catalog/admin/schools/${segment(school)}/terms/${segment(term)}/timetable`, parse.timetable, { signal });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not_found') return undefined;
      throw error;
    }
  }

  /** Homepages that matched no single catalog teacher, with the reason; no staff numbers. */
  unmatchedTeacherSites(school: string, query: Query, signal?: AbortSignal) {
    return this.http.json(
      `/api/v1/catalog/admin/schools/${segment(school)}/teacher-sites/unmatched`,
      parse.unmatched,
      { query, signal },
    );
  }
}

export function useAcademicAdmin() {
  return new AcademicAdminApi(useHttp());
}
