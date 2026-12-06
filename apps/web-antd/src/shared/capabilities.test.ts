import { describe, expect, it } from 'vitest';

import { availableMenus } from '../menus';
import { createCapabilities, routeCapability } from './capabilities';

describe('deployment capabilities', () => {
  it('exposes both Guard pages with the capabilities announced by Guard', async () => {
    const deployment = createCapabilities(async () => Response.json({
      api_version: 1,
      capabilities: ['guard.read', 'guard.view', 'guard.rules.manage', 'guard.captcha.manage', 'guard.evidence.read', 'guard.cases.decide', 'guard.cases.permanent'],
    }));
    await deployment.load();
    const routes = availableMenus(deployment.has, false)
      .flatMap(menu => [menu.path, ...(menu.children?.map(child => child.path) ?? [])]);
    for (const path of ['/system/access-guard', '/moderation/reading-cases']) {
      expect(routes).toContain(path);
      expect(deployment.has(routeCapability(path)!)).toBe(true);
    }
  });
});
