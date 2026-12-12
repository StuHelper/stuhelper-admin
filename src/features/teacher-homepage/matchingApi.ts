import type { CatalogSchemas } from './catalog';

import type { operations } from '@stuhelper/sdk/generated/catalog';
import type { Http } from '#/shared/api/http';

import { cursorPages } from '@stuhelper/sdk/transport';
import { segment } from '#/shared/api/http';
import { useHttp } from '#/shared/session';

import { parseCatalog, teacherSitesPath } from './catalog';

export type ReviewSite = CatalogSchemas['TeacherHomepageReviewSite'];
export type ReviewTeacherSummary =
  CatalogSchemas['TeacherHomepageReviewTeacherSummary'];
export type SiteDecisionInput = CatalogSchemas['TeacherHomepageDecisionInput'];
export type SiteReviewQuery = NonNullable<
  operations['listTeacherHomepageReviewSites']['parameters']['query']
>;
export type TeacherReviewQuery = NonNullable<
  operations['listTeacherHomepageReviewTeachers']['parameters']['query']
>;

const sitePage = parseCatalog('TeacherHomepageReviewSitePage');
const teacherPage = parseCatalog('TeacherHomepageReviewTeacherPage');
const decisionResult = parseCatalog('TeacherHomepageDecisionResult');

export class TeacherMatchingApi {
  constructor(private readonly http: Http) {}

  decide(
    school: string,
    site: string,
    body: SiteDecisionInput,
    key: string,
  ) {
    return this.http.json(
      `${teacherSitesPath(school)}/review/sites/${segment(site)}/decision`,
      decisionResult,
      { method: 'PUT', body, key },
    );
  }

  async site(school: string, id: string, signal: AbortSignal) {
    // The list search is a substring match. Only the requested site may supply
    // the revision for a decision.
    const pages = cursorPages(after => this.sites(
      school, { status: 'all', q: id, limit: 20, after }, signal,
    ), signal);
    for await (const page of pages) {
      const match = page.items.find(item => item.site_id === id);
      if (match || page.items.some(item => item.site_id > id)) return match;
    }
    return undefined;
  }

  sites(school: string, query: SiteReviewQuery, signal?: AbortSignal) {
    return this.http.json(`${teacherSitesPath(school)}/review/sites`, sitePage, {
      query,
      signal,
    });
  }

  teachers(school: string, query: TeacherReviewQuery, signal?: AbortSignal) {
    return this.http.json(
      `${teacherSitesPath(school)}/review/teachers`,
      teacherPage,
      { query, signal },
    );
  }
}

export function useTeacherMatchingApi() {
  return new TeacherMatchingApi(useHttp());
}
