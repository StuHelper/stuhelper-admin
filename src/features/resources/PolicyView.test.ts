import { createStandaloneApp } from '../../../tests/support/query-app';
import { h, nextTick } from 'vue';

import { afterEach, expect, it, vi } from 'vitest';

import { ApiError } from '#/shared/api/errors';

import PolicyView from './PolicyView.vue';

const mock = vi.hoisted(() => ({ json: vi.fn() }));
vi.mock('#/shared/session', () => ({ useHttp: () => ({ json: mock.json }) }));
vi.mock('#/shared/composables/leave', () => ({ useLeaveGuard: vi.fn() }));
vi.mock('#/shared/ui/messages', () => ({ useErrorText: () => (code: string) => code }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const MiB = 1024 * 1024;
const policy = {
  revision: 0,
  allowed_types: ['application/pdf'],
  max_file_size: 30 * MiB,
  max_package_bytes: 120 * MiB,
  max_package_files: 10,
  max_package_parts: 4,
  package_ttl_seconds: 900,
};
const limits = {
  allowed_types: ['application/pdf', 'text/plain'],
  max_file_size: 80 * MiB,
  max_package_bytes: 250 * MiB,
  max_package_files: 30,
  max_package_parts: 100,
};
type Write = { body: typeof policy; key: string; method: 'PUT' };

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  mock.json.mockReset();
});

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

async function mount() {
  const root = document.createElement('div');
  document.body.append(root);
  const app = createStandaloneApp({ render: () => h(PolicyView) });
  app.mount(root);
  cleanup = () => {
    app.unmount();
    root.remove();
  };
  await settle();
  return root;
}

function input(root: HTMLElement, name: string) {
  const field = root.querySelector<HTMLInputElement>(`#resource-policy-${name}`);
  expect(field).not.toBeNull();
  return field!;
}

function button(root: HTMLElement, label: string) {
  const match = [...root.querySelectorAll('button')].find((node) => node.textContent?.trim() === label);
  expect(match).toBeDefined();
  return match!;
}

async function fill(field: HTMLInputElement, value: string) {
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

async function submit(root: HTMLElement) {
  root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await settle();
}

it('shows current upload and package policy and retries the original reason-free write', async () => {
  const attempts: Write[] = [];
  mock.json.mockImplementation(async (path: string, _parse: unknown, options?: Write) => {
    if (path === '/api/v1/resources/admin/upload-purposes') {
      throw new ApiError('forbidden', false, 403);
    }
    if (path === '/api/v1/admin/school-options') {
      return { items: [], default_school_id: '' };
    }
    expect(path).toBe('/api/v1/resources/admin/policy');
    if (options?.method !== 'PUT') return { ...policy, limits };
    attempts.push(options);
    if (attempts.length === 1) throw new ApiError('timeout', true);
    return { ...options.body, revision: 1 };
  });

  const root = await mount();
  expect(input(root, 'max-file-size').value).toBe('30');
  expect(input(root, 'package-lifetime').value).toBe('15');
  expect(button(root, 'page.common.save').disabled).toBe(true);
  expect(root.querySelector('[name="reason"]')).toBeNull();
  expect(root.querySelector('[name="scope"]')).toBeNull();

  await fill(input(root, 'max-file-size'), '81');
  expect(button(root, 'page.common.save').disabled).toBe(true);
  await fill(input(root, 'max-file-size'), '45');
  await fill(input(root, 'package-lifetime'), '20');
  expect(button(root, 'page.common.save').disabled).toBe(false);
  await submit(root);
  expect(input(root, 'max-file-size').disabled).toBe(true);

  button(root, 'page.common.retryOriginal').click();
  await settle();
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  expect(attempts[0]?.key).toBeTruthy();
  expect(attempts[0]?.body).toEqual({
    ...policy,
    max_file_size: 45 * MiB,
    package_ttl_seconds: 1200,
  });
  expect(root.textContent).toContain('page.common.saved');
  expect(input(root, 'max-file-size').value).toBe('45');
  expect(button(root, 'page.common.save').disabled).toBe(true);
});

it('requires reloading a concurrent policy revision and clears settings after revocation', async () => {
  let revision = 0;
  let denied = false;
  mock.json.mockImplementation(async (path: string, _parse: unknown, options?: Write) => {
    if (path === '/api/v1/resources/admin/upload-purposes') {
      throw new ApiError('forbidden', false, 403);
    }
    if (path === '/api/v1/admin/school-options') {
      return { items: [], default_school_id: '' };
    }
    if (options?.method === 'PUT') {
      if (denied) throw new ApiError('forbidden', false, 403);
      revision++;
      throw new ApiError('conflict', false, 409);
    }
    return { ...policy, limits, revision, max_file_size: (30 + revision) * MiB };
  });

  const root = await mount();
  await fill(input(root, 'max-file-size'), '50');
  await submit(root);
  expect(button(root, 'page.common.save').disabled).toBe(true);
  button(root, 'resourcePolicy.reloadCurrent').click();
  await settle();
  expect(input(root, 'max-file-size').value).toBe('31');

  denied = true;
  await fill(input(root, 'max-file-size'), '50');
  await submit(root);
  expect(root.querySelector('form')).toBeNull();
  expect(root.textContent).toContain('forbidden');
});
