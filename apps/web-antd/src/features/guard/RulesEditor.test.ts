import type { components } from '#/api/guard.gen';

import { computed, createApp, h, nextTick, ref } from 'vue';

import { afterEach, expect, it, vi } from 'vitest';

import RulesEditor from './RulesEditor.vue';

type Rules = components['schemas']['RulesConfiguration']['rules'];
type Calculation = components['schemas']['ThresholdCalculation'];

vi.mock('@vben/locales', () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, string>) => [key, ...Object.values(args ?? {})].join(' '),
  }),
}));
vi.mock('#/shared/format', () => ({
  useFormat: () => computed(() => ({ number: String, dateTime: (value: string) => `date:${value}` })),
}));

const cleanup: (() => void)[] = [];
afterEach(() => { for (const dispose of cleanup.splice(0)) dispose(); });

const automatic = { source: 'automatic' as const, auto_min: 15, auto_max: 40 };
function fixture(): Rules {
  return [
    { category: 'catalog.list', rule: 'quota', mode: 'shadow', thresholds: [{ window_seconds: 60, ...automatic }] },
    { category: 'catalog.detail', rule: 'quota', mode: 'shadow', thresholds: [{ window_seconds: 60, ...automatic }, { window_seconds: 3600, ...automatic }] },
    { category: 'catalog.detail', rule: 'coverage', mode: 'shadow', thresholds: [{ window_seconds: 600, ...automatic }] },
  ];
}

function mount(rules: Rules, options: { activeRules?: Rules; disabled?: boolean; thresholds?: Calculation[] } = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const draft = ref(rules);
  const category = ref<Rules[number]['category']>('catalog.list');
  const valid = ref(false);
  const app = createApp(() => h(RulesEditor, {
    modelValue: draft.value,
    category: category.value,
    ...options,
    'onUpdate:modelValue': (value: Rules) => { draft.value = value; },
    onValidity: (value: boolean) => { valid.value = value; },
  }));
  app.mount(host);
  cleanup.push(() => { app.unmount(); host.remove(); });
  return { category, draft, host, valid };
}

function field<T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(host: Element, text: string) {
  const label = [...host.querySelectorAll('label')].find((candidate) => candidate.textContent?.trim() === text);
  expect(label?.htmlFor).toBeTruthy();
  return document.querySelector(`#${CSS.escape(label!.htmlFor)}`) as T;
}

async function edit(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  field.value = value;
  field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  await nextTick();
}

it('edits only the chosen category, rule and threshold window without mutating the original policy', async () => {
  const initial = fixture();
  const { category, draft, host, valid } = mount(initial);
  category.value = 'catalog.detail';
  await nextTick();
  await edit(field<HTMLSelectElement>(host, 'page.accessGuard.rules.state page.accessGuard.rule.quota'), 'off');
  const secondWindow = [...host.querySelectorAll('fieldset')]
    .find((group) => group.querySelector('legend')?.textContent?.trim() === 'page.accessGuard.rules.window 3600')!;
  expect(secondWindow).toBeTruthy();
  await edit(field<HTMLSelectElement>(secondWindow, 'page.accessGuard.rules.source'), 'manual');
  expect(valid.value).toBe(false);
  category.value = 'catalog.list';
  await nextTick();
  expect(valid.value).toBe(false);
  category.value = 'catalog.detail';
  await nextTick();
  const manualWindow = [...host.querySelectorAll('fieldset')]
    .find((group) => group.querySelector('legend')?.textContent?.trim() === 'page.accessGuard.rules.window 3600')!;
  await edit(field<HTMLInputElement>(manualWindow, 'page.accessGuard.rules.value'), '25');
  await edit(field<HTMLTextAreaElement>(manualWindow, 'page.accessGuard.rules.reason'), 'Protect the class list during enrollment.');

  expect(valid.value).toBe(true);
  expect(initial).toEqual(fixture());
  expect(draft.value).toEqual([
    initial[0],
    { ...initial[1], mode: 'off', thresholds: [
      initial[1]!.thresholds[0],
      { ...automatic, window_seconds: 3600, source: 'manual', manual_value: 25, manual_reason: 'Protect the class list during enrollment.' },
    ] },
    initial[2],
  ]);
  await edit(field<HTMLSelectElement>(manualWindow, 'page.accessGuard.rules.source'), 'automatic');
  expect(draft.value[1]!.thresholds[1]).toEqual(initial[1]!.thresholds[1]);
});

it('shows every rule for the requested category with edits disabled for a read-only operator', async () => {
  const { category, draft, host } = mount(fixture(), { disabled: true });
  category.value = 'catalog.detail';
  await nextTick();
  expect(field<HTMLSelectElement>(host, 'page.accessGuard.rules.state page.accessGuard.rule.quota').matches(':disabled')).toBe(true);
  expect(field<HTMLSelectElement>(host, 'page.accessGuard.rules.state page.accessGuard.rule.coverage').matches(':disabled')).toBe(true);
  expect(draft.value).toEqual(fixture());
});

it('shows active per-period threshold calculations even after a draft source change', async () => {
  const rules = fixture();
  const base = {
    key: { category: 'catalog.list', rule: 'quota', window_seconds: 60 },
    method: 'p95_times_1_20',
    sample_start_at: '2026-11-20T00:00:00Z',
    sample_end_at: '2026-12-04T00:00:00Z',
    calculated_at: '2026-12-04T01:00:00Z',
  } as const;
  const thresholds: Calculation[] = [
    { ...base, tide: false, quantile_value: 20, sample_count: 50, value: 24, status: 'calculated' },
    { ...base, tide: true, sample_count: 2, value: 15, status: 'insufficient_samples' },
    { ...base, key: { ...base.key, category: 'catalog.detail' }, tide: false, quantile_value: 100, sample_count: 50, value: 120, status: 'calculated' },
  ];
  const { host } = mount(rules, { activeRules: fixture(), thresholds });
  const window = host.querySelector('fieldset')!;
  const source = field<HTMLSelectElement>(window, 'page.accessGuard.rules.source');
  await edit(source, 'manual');
  expect(window.textContent).toContain('page.accessGuard.rules.regularPeriod');
  expect(window.textContent).toContain('page.accessGuard.rules.tidePeriod');
  expect(window.textContent).toContain('page.accessGuard.rules.insufficient');
  expect(window.textContent).toContain('page.accessGuard.rules.methodP95');
  expect(window.textContent).toContain('date:2026-11-20T00:00:00Z');
  expect(window.textContent).toContain('date:2026-12-04T01:00:00Z');
  expect([...window.querySelectorAll('dd')].map((item) => item.textContent?.trim())).toEqual(expect.arrayContaining(['24', '20', '50', '2', '15']));
  expect(window.textContent).not.toContain('120');
});

it('shows the active lower bound before the first automatic calculation', () => {
  const { host } = mount(fixture(), { activeRules: fixture(), thresholds: [] });
  const window = host.querySelector('fieldset')!;
  expect(window.textContent).toContain('page.accessGuard.rules.noValue');
  expect([...window.querySelectorAll('dd')].map((item) => item.textContent?.trim())).toContain('15');
});
