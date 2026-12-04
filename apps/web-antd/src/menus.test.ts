import { describe, expect, it } from 'vitest';

import { availableMenus, menus } from './menus';
import { pageTitles } from './navigation';

describe('Admin sidebar', () => {
  it('orders the approved sections without moving routes or splitting Content', () => {
    expect(menus.map(menu => menu.name)).toEqual([
      'page.menu.overview', 'navigation.people', 'navigation.content', 'navigation.community', 'navigation.risk',
      'page.menu.billingGroup', 'navigation.openPlatform', 'navigation.storage', 'navigation.system', 'navigation.audit',
    ]);
    const paths = menus.flatMap(menu => menu.children?.map(item => item.path) ?? [menu.path]);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.toSorted()).toEqual(Object.keys(pageTitles).toSorted());
    expect(menus.find(menu => menu.name === 'navigation.content')?.children?.map(item => item.path)).toEqual([
      '/moderation/queue', '/moderation/content', '/resources/reviews', '/resources', '/catalog',
      '/catalog/teacher-sites', '/catalog/teacher-sites/requests', '/moderation/presentation',
      '/moderation/policies', '/resources/categories', '/resources/directories', '/catalog/imports', '/catalog/timetable',
    ]);
  });

  it('hides groups without an authorized, deployed page', () => {
    const permitted = new Set(['/', '/system/access-guard', '/system/lookup']);
    const available = availableMenus(cap => cap === 'information-query.query', false, menus, path => path.startsWith('/menu/') || permitted.has(path));
    expect(available.flatMap(menu => menu.children?.map(item => item.path) ?? [menu.path])).toEqual(['/', '/system/lookup']);
  });
});
