import { ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { createStandaloneApp } from '../../../tests/support/query-app';
import { ApiError } from '#/shared/api/errors';
import DirectoriesView from './DirectoriesView.vue';

const mock = vi.hoisted(() => ({ json: vi.fn(), fetch: vi.fn(), administrator: true }));
vi.mock('#/shared/session', () => ({ useHttp: () => ({ json: mock.json }), useSession: () => ({ session: ref({ administrator: mock.administrator }) }) }));
vi.mock('#/shared/composables/leave', () => ({ useLeaveGuard: vi.fn() }));
vi.mock('#/shared/ui/messages', () => ({ useErrorText: () => (code: string) => code }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('en-US') }) }));
vi.mock('../academic/campus', () => ({ useCampusId: () => ref('school') }));
vi.mock('#/shared/query', async importOriginal => ({
  ...await importOriginal<typeof import('#/shared/query')>(),
  useBatchers: () => ({ catalogObjects: { fetch: mock.fetch } }),
}));

it.each([
  { administrator: true, allowed: 'school', prefix: '/api/v1/catalog/admin/objects' },
  { administrator: false, allowed: 'school', prefix: '/api/v1/catalog/admin/objects' },
  { administrator: false, allowed: 'other', prefix: '/api/v1/catalog/objects' },
])('uses the authorized catalog for directory names and choices and recovers a failed page without losing folders ($administrator, $allowed)', async ({ administrator, allowed, prefix }) => {
  mock.administrator = administrator;
  mock.json.mockReset();
  const course = { name: 'Fixture course', school_id: 'school', kind: 'course', id: 'course' };
  const folder = { id: 'folder', course_id: course.id, enabled: true, names: { 'en-US': 'Fixture folder' } };
  const pages = vi.fn()
    .mockResolvedValueOnce({ items: [folder], next_cursor: 'cursor' })
    .mockRejectedValueOnce(new ApiError('network'))
    .mockRejectedValueOnce(new ApiError('forbidden', false, 403));
  mock.fetch.mockRejectedValue(new ApiError('forbidden', false, 403));
  mock.json.mockImplementation(async (path, _parse, options) => {
    if (path === '/api/v1/resources/directories') return pages(options.query.after);
    if (path === '/api/v1/admin/school-options') {
      expect(options.query.capability).toBe('catalog.maintain');
      return { items: [{ id: allowed, name: 'School' }], default_school_id: allowed };
    }
    if (path.startsWith(prefix)) return { items: [course], next: '' };
    throw new ApiError('forbidden', false, 403);
  });
  const root = document.createElement('div');
  document.body.append(root);
  const app = createStandaloneApp(DirectoriesView);
  app.mount(root);
  const click = (key: string) => {
    const item = [...root.querySelectorAll('button')].find(button => button.textContent?.includes(key));
    expect(item).toBeDefined();
    item!.click();
  };
  try {
    await vi.waitFor(() => expect(root.textContent).toContain('Fixture folder'));
    click('page.resources.newFolder');
    await vi.waitFor(() => expect(mock.json.mock.calls.map(([path]) => path)).toEqual(expect.arrayContaining([
      prefix + '/lookup', prefix,
    ])));
    expect(root.textContent).toContain('Fixture course');
    expect(mock.fetch).not.toHaveBeenCalled();
    click('page.common.loadMore');
    await vi.waitFor(() => expect(root.textContent).toContain('network'));
    expect(root.textContent).toContain('Fixture folder');
    click('page.common.retry');
    await vi.waitFor(() => expect(root.textContent).toContain('forbidden'));
    expect(root.textContent).not.toContain('Fixture folder');
    expect(pages.mock.calls).toEqual([[''], ['cursor'], ['cursor']]);
  } finally {
    app.unmount();
    root.remove();
  }
});
