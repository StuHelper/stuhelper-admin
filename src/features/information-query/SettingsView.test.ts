// @vitest-environment happy-dom
import { createQueryApp } from '../../../tests/support/query-app';
import { nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSessionStore, sessionKey } from '#/shared/session';

import SettingsView from './SettingsView.vue';

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: () => {},
  onBeforeRouteUpdate: () => {},
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, te: () => true }),
}));

vi.mock('#/shared/ui/AdminPage.vue', () => ({
  default: { template: '<div><slot /></div>' },
}));

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  vi.restoreAllMocks();
});

describe('InformationQuery SettingsView authorized groups management', () => {
  it('loads, validates, normalizes, and saves authorized bot query groups with idempotency key', async () => {
    let settings = {
      revision: '3',
      bot_enabled: true,
      bot_configured: true,
      retention_months: 12,
      prune_paused: false,
      authorized_groups: [] as Array<{ group_id: string; label?: string; platform: string; school: string }>,
    };
    const savedBodies: Array<Record<string, unknown>> = [];

    const fetcher: typeof fetch = async (input, init) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/v1/admin/school-options') return Response.json({ items: [{id:'school',name:'Demo University'}], default_school_id:'school' });
      if (path === '/api/v1/information-query/admin/settings') {
        if (init?.method === 'PUT') {
          const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
          savedBodies.push(parsed);
          settings = {
            ...settings,
            bot_enabled: Boolean(parsed.bot_enabled),
            retention_months: Number(parsed.retention_months),
            prune_paused: Boolean(parsed.prune_paused),
            authorized_groups: parsed.authorized_groups as typeof settings.authorized_groups,
            revision: '4',
          };
        }
        return Response.json(settings);
      }
      return Response.json({}, { status: 404 });
    };

    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal(
      'window',
      Object.assign(globalThis.window, {
        location: { assign: vi.fn(), href: 'http://localhost/', origin: 'http://localhost' },
      }),
    );

    const store = createSessionStore(fetcher);
    const root = document.createElement('div');
    document.body.append(root);
    const app = createQueryApp(SettingsView);
    app.provide(sessionKey, store);
    app.mount(root);
    cleanups.push(() => {
      app.unmount();
      root.remove();
    });

    await vi.waitFor(() => {
      expect(root.textContent).toContain('informationQuerySettings.authorizedGroupsEmpty');
    });

    const addBtn = [...root.querySelectorAll('button')].find(btn =>
      btn.textContent?.includes('informationQuerySettings.addGroup'),
    ) as HTMLButtonElement;
    expect(addBtn).toBeDefined();
    addBtn.click();
    await nextTick();

    const submit = root.querySelector('button[type="submit"]') as HTMLButtonElement;
    // Empty group_id is invalid so submit stays disabled.
    expect(submit.disabled).toBe(true);

    const groupIdInput = root.querySelector('input[aria-label="informationQuerySettings.groupId"]') as HTMLInputElement;
    const schoolInput = root.querySelector('[aria-label="informationQuerySettings.groupSchool"]') as HTMLSelectElement;
    const labelInput = root.querySelector('input[aria-label="informationQuerySettings.groupLabel"]') as HTMLInputElement;

    groupIdInput.value = 'dev_group_openid_01';
    groupIdInput.dispatchEvent(new Event('input'));
    await nextTick();
    expect(submit.disabled).toBe(true);
    expect(schoolInput.value).toBe('');
    schoolInput.value = '*';
    schoolInput.dispatchEvent(new Event('change'));
    labelInput.value = 'Dev';
    labelInput.dispatchEvent(new Event('input'));
    await nextTick();

    expect(submit.disabled).toBe(false);
    submit.click();

    await vi.waitFor(() => {
      expect(savedBodies.length).toBe(1);
    });
    expect(savedBodies[0]).toEqual({
      expected_revision: '3',
      bot_enabled: true,
      retention_months: 12,
      prune_paused: false,
      authorized_groups: [
        { platform: 'official', group_id: 'DEV_GROUP_OPENID_01', school: '*', label: 'Dev' },
      ],
    });
  });
});
