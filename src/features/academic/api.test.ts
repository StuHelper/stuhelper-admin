import { describe, expect, it, vi } from 'vitest';

import { Http } from '#/shared/api/http';

import { AcademicAdminApi, parseCatalogImport } from './api';

// Records the request path of each call; responses are not inspected here. The fake
// implements only json(), the one Http method these reads use, hence the cast.
function fake() {
  const paths: string[] = [];
  const http = { json: vi.fn(async (path: string) => { paths.push(path); return { items: [], next: '' }; }) };
  return { api: new AcademicAdminApi(http as never), paths };
}

describe('catalog reads hidden from the public catalog', () => {
  it('reads teaching classes, offerings and schedules from the maintenance endpoint', async () => {
    const { api, paths } = fake();
    for (const kind of ['class', 'term_course', 'assignment', 'schedule']) await api.objects({ kind, school_id: 's' });
    await api.objects({ kind: 'teacher', school_id: 's', class_id: 'c' });
    expect(paths).toEqual(Array.from({ length: 5 }, () => '/api/v1/catalog/admin/objects'));
  });

  it('keeps public reads for visible kinds and for lists without a school', async () => {
    const { api, paths } = fake();
    await api.objects({ kind: 'teacher', school_id: 's' });
    await api.objects({ kind: 'school' });
    await api.objects({ kind: 'class' });
    expect(paths).toEqual(['/api/v1/catalog/objects', '/api/v1/catalog/objects', '/api/v1/catalog/objects']);
  });

  it('loads the review drawer teacher options and target lookup with catalog public addresses', async () => {
    const teacher = {
      id: 'teacher-1', kind: 'teacher', school_id: 'school', name: '任课教师',
      canonical_id: 'teacher-1', credits: 0, address_id: 'teacher-abc', aliases: [],
      revision: 1, updated_at: '2026-11-29T00:00:00Z',
    };
    const http = new Http(async (input) => Response.json(
      String(input).includes('/lookup') ? { items: [teacher], missing_ids: [] } : { items: [teacher], next: '' },
    ));
    const api = new AcademicAdminApi(http);
    await expect(api.options({ kind: 'teacher', course_id: 'course', term_id: 'term', school_id: 'school' })).resolves.toEqual([teacher]);
    await expect(api.lookup([teacher.id])).resolves.toEqual(new Map([[teacher.id, teacher]]));
  });

  it('uses the maintenance endpoint for maintenance lists and summaries', async () => {
    const { api, paths } = fake();
    await api.objects({ kind: 'course', school_id: 's' }, undefined, true);
    await api.summary('x').catch(() => undefined);
    expect(paths).toEqual(['/api/v1/catalog/admin/objects', '/api/v1/catalog/admin/objects/x/summary']);
  });
});

describe('catalog 0.10.0 course identity fields', () => {
  it('accepts a course with an English name, former codes, former names and hours', async () => {
    const { isValidWith } = await import('#/shared/api/validate');
    const { catalogSchemas } = await import('#/shared/api/schemas/catalog');
    const course = { id: 'c', kind: 'course', school_id: 's', name: 'Course', code: 'NEW101', credits: 2, hours: 32, english_name: 'Course', former_codes: ['OLD101'], former_names: ['Old Course'], canonical_id: 'c', aliases: [], revision: 1, updated_at: '2026-11-18T00:00:00Z' };
    expect(isValidWith(catalogSchemas.Object!, course)).toBe(true);
    expect(isValidWith(catalogSchemas.Page!, { items: [course], next: '' })).toBe(true);
  });

  it('accepts >1000 enrollments and >1000 preview changes in catalog imports (A-02)', async () => {
    const enrollments = Array.from({ length: 1500 }, (_, index) => ({
      active: true,
      course_id: 'course-1',
      id: `enr-${index}`,
      school_id: 'buaa',
      subject: `student-${index}`,
      teacher_ids: ['teacher-1'],
      term_id: '2026-fall',
    }));
    const raw = JSON.stringify({
      enrollments,
      fetched_at: '2026-11-18T00:00:00Z',
      objects: [],
      revision: 1,
      school_id: 'buaa',
      source_id: 'jwxt',
    });
    const parsed = parseCatalogImport(raw);
    expect(parsed.enrollments).toHaveLength(1500);

    const changes = Array.from({ length: 1500 }, (_, index) => ({
      fields: ['name'],
      id: `obj-${index}`,
      kind: 'course',
      state: 'new',
    }));
    const api = new AcademicAdminApi(
      new Http(async () =>
        Response.json({
          changes,
          code: '',
          preview_token: 'tok-1',
          valid: true,
        }),
      ),
    );
    const preview = await api.previewImport(parsed, 'key-1');
    expect(preview.changes).toHaveLength(1500);
  });
});

it('keeps the maintenance scope when catalog options span eleven pages', async () => {
  let page = 0;
  const api = new AcademicAdminApi(new Http(async input => {
    const url = new URL(String(input), 'https://example.test');
    expect(url.pathname).toBe('/api/v1/catalog/admin/objects');
    expect(url.searchParams.get('after')).toBe(page ? String(page) : null);
    page++;
    return Response.json({ items: [], next: page < 11 ? String(page) : '' });
  }));
  await api.options({ kind: 'teacher', school_id: 'school' }, undefined, true);
  expect(page).toBe(11);
});
