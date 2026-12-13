// @vitest-environment happy-dom
import { createQueryApp } from '../../../tests/support/query-app';
import { nextTick } from 'vue';

import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  server.resetHandlers();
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
      authorized_groups: [] as Array<{ authorization_mode?: string; group_id: string; label?: string; platform: string; school: string }>,
    };
    const savedBodies: Array<Record<string, unknown>> = [];

    const keys: Array<string | null> = [];
    const path = '/api/v1/information-query/admin/settings';
    server.use(
      http.get('/api/v1/admin/school-options', () => HttpResponse.json({
        items: [{ id: 'school', name: 'Demo University' }],
        default_school_id: 'school',
      })),
      http.get(path, () => HttpResponse.json(settings)),
      http.put(path, async ({ request }) => {
        const parsed = await request.json() as Record<string, unknown>;
        keys.push(request.headers.get('Idempotency-Key'));
        savedBodies.push(parsed);
        settings = {
          ...settings,
          bot_enabled: Boolean(parsed.bot_enabled),
          retention_months: Number(parsed.retention_months),
          prune_paused: Boolean(parsed.prune_paused),
          authorized_groups: parsed.authorized_groups as typeof settings.authorized_groups,
          revision: '4',
        };
        return HttpResponse.json(settings);
      }),
    );

    const store = createSessionStore(fetch);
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

    const modeSelect = root.querySelector('[aria-label="informationQuerySettings.authorizationMode"]') as HTMLSelectElement;
    const groupIdInput = root.querySelector('input[aria-label="informationQuerySettings.groupId"]') as HTMLInputElement;
    const schoolInput = root.querySelector('[aria-label="informationQuerySettings.groupSchool"]') as HTMLSelectElement;
    const labelInput = root.querySelector('input[aria-label="informationQuerySettings.groupLabel"]') as HTMLInputElement;

    expect(modeSelect.value).toBe('individual');
    expect(root.textContent).not.toContain('informationQuerySettings.groupModeWarning');
    modeSelect.value = 'group';
    modeSelect.dispatchEvent(new Event('change'));
    await nextTick();
    expect(root.textContent).toContain('informationQuerySettings.groupModeWarning');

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
    expect(keys).toEqual([expect.stringMatching(/\S+/)]);
    expect(savedBodies[0]).toEqual({
      expected_revision: '3',
      bot_enabled: true,
      retention_months: 12,
      prune_paused: false,
      authorized_groups: [
        { authorization_mode: 'group', platform: 'official', group_id: 'DEV_GROUP_OPENID_01', school: '*', label: 'Dev' },
      ],
    });
  });
});
