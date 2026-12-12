import { describe, expect, it } from 'vitest';

import { Http } from '#/shared/api/http';

import { createCandidateControl, loadCandidates, loadSchoolCandidates } from './admin-candidates';

function client(handler: (url: URL) => Response) {
  return new Http(async (input) => handler(new URL(String(input), 'http://example.test')));
}

const signal = new AbortController().signal;

describe('administrative candidates', () => {
  it('keeps identifiers out of rendered option text and gives stale choices no alternate target', () => {
    const control = createCandidateControl();
    const university = { value: 'private-school-id', label: 'Demo University' };
    const other = { value: 'another-private-id', label: 'Demo University' };
    const [first] = control.options([university]);
    const [second, same] = control.options([other, university]);

    expect(first?.value).not.toBe(university.value);
    expect(first).toEqual(same);
    expect(first?.value).not.toEqual(second?.value);
    expect(control.identify(first?.value ?? '', [other, university])).toBe(university.value);
    expect(control.identify(first?.value ?? '', [other])).toBeUndefined();
    control.clear();
    expect(control.options([university])[0]?.value).not.toBe(first?.value);
  });

  it('uses the authorized school directory and does not fabricate a school identity', async () => {
    const http = client((url) => {
      expect(url.pathname).toBe('/api/v1/admin/school-options');
      expect(url.searchParams.get('capability')).toBe('catalog.maintain');
      return Response.json({
        items: [{ id: 'hidden-id', name: 'Synthetic University' }],
        default_school_id: 'hidden-id',
      });
    });
    await expect(loadSchoolCandidates(http, 'catalog.maintain', signal)).resolves.toEqual({
      items: [{ value: 'hidden-id', label: 'Synthetic University' }],
      defaultSchool: 'hidden-id',
    });
  });

  it('rejects an unauthorized default and missing labels', async () => {
    for (const result of [
      { items: [{ id: 'a', name: 'School Alpha' }], default_school_id: 'outside' },
      { items: [{ id: 'a', name: '' }], default_school_id: 'a' },
    ]) {
      const http = client(() => Response.json(result));
      await expect(loadSchoolCandidates(http, 'catalog.maintain', signal)).rejects.toMatchObject({ code: 'incompatible' });
    }
  });

  it('searches paginated role names and never displays the role key', async () => {
    const http = client((url) => {
      expect(url.pathname).toBe('/api/v1/platform/admin/roles');
      expect(url.searchParams.get('keyword')).toBe('Library');
      expect(url.searchParams.get('cursor')).toBe('first-page-cursor');
      return Response.json({
        items: [{ id: 'private-role-key', name: 'Library team', capabilities: ['resources.manage'] }],
        next_cursor: 'second-page-cursor',
      });
    });
    await expect(loadCandidates(http, 'role', 'Library', 'first-page-cursor', signal, () => undefined)).resolves.toEqual({
      items: [{ value: 'private-role-key', label: 'Library team' }],
      next: 'second-page-cursor',
    });
  });

  it('filters disabled and unlabelled modules and respects workflow applicability', async () => {
    const http = client(() => Response.json([
      { id: 'catalog', state: 'ready' },
      { id: 'resources', state: 'ready' },
      { id: 'storage', state: 'disabled' },
      { id: 'unknown-internal-module', state: 'ready' },
    ]));
    const moduleLabel = (value: string) => new Map([
      ['catalog', 'Course catalog'], ['resources', 'Resources'], ['storage', 'Storage'],
    ]).get(value);

    await expect(loadCandidates(http, 'module', '', '', signal, moduleLabel, ['catalog', 'storage'])).resolves.toEqual({
      items: [{ value: 'catalog', label: 'Course catalog' }],
      next: '',
    });
  });
});
