// @vitest-environment happy-dom
import type { VNode } from 'vue';

import { createApp, defineComponent, h, nextTick, ref } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import CaptchaEditor from './CaptchaEditor.vue';
import CaptchaUsage from './CaptchaUsage.vue';

vi.mock('@vben/locales', () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, string>) =>
      values ? [key, ...Object.values(values)].join(' ') : key,
  }),
}));
vi.mock('#/shared/format', () => ({
  useFormat: () => ({ value: { number: (value: number) => value.toLocaleString('en-US') } }),
}));

const config: InstanceType<typeof CaptchaEditor>['$props']['modelValue'] = {
  enabled: false,
  emergency_quota_only: false,
  scenes: [
    { level: 1, scene_id: 'fixture-low' },
    { level: 2, scene_id: 'fixture-medium' },
    { level: 3, scene_id: '' },
  ],
  categories: [
    { category: 'catalog.list', enabled: false },
    { category: 'catalog.detail', enabled: false },
    { category: 'teacher.list', enabled: false },
    { category: 'teacher.detail', enabled: false },
    { category: 'review.read', enabled: true },
    { category: 'resource.meta', enabled: false },
    { category: 'resource.download', enabled: false },
    { category: 'search', enabled: false },
  ],
};

const key = 'page.accessGuard.captcha';
const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

function mountView(render: () => VNode) {
  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp(defineComponent({ setup: () => render }));
  app.mount(root);
  disposers.push(() => { app.unmount(); root.remove(); });
  return root;
}

function mount(readOnly = false) {
  const current = ref(config);
  const updates = vi.fn((next: typeof config) => { current.value = next; });
  const validity = vi.fn();
  const root = mountView(() => h(CaptchaEditor, {
    modelValue: current.value, 'onUpdate:modelValue': updates, onValidity: validity, readOnly,
  }));
  return { root, current, updates, validity };
}

function field(root: HTMLElement, label: string) {
  const found = [...root.querySelectorAll('label')].find((item) => item.textContent?.trim() === label)?.control;
  expect(found).toBeInstanceOf(HTMLInputElement);
  return found as HTMLInputElement;
}

async function inputValue(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

async function check(input: HTMLInputElement, checked: boolean) {
  input.checked = checked;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await nextTick();
}

describe('Guard CAPTCHA configuration', () => {
  it('emits independent draft updates for the scenario, category, emergency downgrade and global setting', async () => {
    const { root, current, updates } = mount();
    const high = field(root, `${key}.scene page.accessGuard.level.L3`);
    expect(high.value).toBe('');
    await inputValue(high, 'fixture-high');
    await check(field(root, `${key}.category page.accessGuard.category.catalog.list`), true);
    await check(field(root, `${key}.emergency`), true);
    await check(field(root, `${key}.enabled`), true);

    expect(updates).toHaveBeenCalledTimes(4);
    expect(current.value).toEqual({
      ...config, enabled: true, emergency_quota_only: true,
      categories: [{ category: 'catalog.list', enabled: true }, ...config.categories.slice(1)],
      scenes: [...config.scenes.slice(0, 2), { level: 3, scene_id: 'fixture-high' }],
    });
    expect(config.scenes[2]?.scene_id).toBe('');
    expect(config.categories[0]?.enabled).toBe(false);
    expect(root.querySelectorAll('input[type=password]')).toHaveLength(0);
  });

  it('marks a CAPTCHA draft invalid until every scenario and a target category are configured', async () => {
    const { root, validity } = mount();
    const high = field(root, `${key}.scene page.accessGuard.level.L3`);
    expect(validity).toHaveBeenLastCalledWith(true);
    await check(field(root, `${key}.enabled`), true);
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(root.textContent).toContain(`${key}.invalidScene`);
    await inputValue(high, 'fixture-low');
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(root.textContent).toContain(`${key}.duplicateScenes`);
    await inputValue(high, 'fixture-high');
    expect(validity).toHaveBeenLastCalledWith(true);
    await check(field(root, `${key}.category page.accessGuard.category.review.read`), false);
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(root.textContent).toContain(`${key}.noEnabledCategory`);
  });

  it('keeps view-only CAPTCHA settings visible and prevents editing or emitting updates', async () => {
    const { root, updates } = mount(true);
    const low = field(root, `${key}.scene page.accessGuard.level.L1`);
    const enabled = field(root, `${key}.enabled`);
    expect(low.value).toBe('fixture-low');
    expect([...root.querySelectorAll('input')].every((input) => input.disabled)).toBe(true);
    await inputValue(low, 'fixture-changing');
    await check(enabled, true);
    expect(updates).not.toHaveBeenCalled();
  });

  it('shows unreported quota separately from a valid zero', async () => {
    const usage = ref<InstanceType<typeof CaptchaUsage>['$props']['usage']>({ calls: 0 });
    const root = mountView(() => h(CaptchaUsage, { usage: usage.value }));
    expect([...root.querySelectorAll('dd')].map((item) => item.textContent?.trim())).toEqual(['0', `${key}.unavailable`]);
    usage.value = { calls: 1200, remaining: 0 };
    await nextTick();
    expect([...root.querySelectorAll('dd')].map((item) => item.textContent?.trim())).toEqual(['1,200', '0']);
  });
});
