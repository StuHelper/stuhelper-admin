import type { Component, Ref } from 'vue';

import { createApp, h, nextTick, ref } from 'vue';

import { preferences } from '@vben/preferences';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import ActionsEditor from './ActionsEditor.vue';
import SignalEditor from './SignalEditor.vue';
import TideEditor from './TideEditor.vue';

vi.mock('@vben/locales', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vben/locales')>(),
  useI18n: () => ({
    locale: ref('en-US'),
    t: (key: string, values?: { rule?: string }) => values?.rule ? `${key}:${values.rule}` : key,
  }),
}));
vi.mock('@vben/preferences', () => ({
  preferences: { app: { timezone: 'Asia/Shanghai' } },
}));

const unmount: Array<() => void> = [];
beforeEach(() => { preferences.app.timezone = 'Asia/Shanghai'; });
afterEach(() => { for (const stop of unmount.splice(0)) stop(); });

function mount<T>(component: Component, initial: T, props: Record<string, unknown> = {}) {
  const model = ref(initial) as Ref<T>;
  const valid = ref<boolean>();
  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp(() => h(component, {
    ...props,
    modelValue: model.value,
    onValidity: (value: boolean) => { valid.value = value; },
    'onUpdate:modelValue': (value: T) => { model.value = value; },
  }));
  app.mount(root);
  unmount.push(() => {
    app.unmount();
    root.remove();
  });
  return { root, model, valid };
}

function control<T extends HTMLElement>(root: HTMLElement, text: string): T {
  const label = [...root.querySelectorAll('label')].find((item) => item.textContent?.trim() === text);
  expect(label?.htmlFor).toBeTruthy();
  const field = root.querySelector(`[id="${label!.htmlFor}"]`);
  expect(field).not.toBeNull();
  return field as T;
}

async function select(field: HTMLSelectElement, value: string) {
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await nextTick();
}

async function fill(field: HTMLInputElement, value: string) {
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

it('changes only the selected category and limits CAPTCHA to levels one through three', async () => {
  const rows = [
    ...[0, 1, 2, 3, 4].map((level) => ({ category: 'catalog.detail', level, action: 'allow' })),
    { category: 'review.read', level: 2, action: 'suspend' },
  ];
  const { root, model } = mount(ActionsEditor, rows, { category: 'catalog.detail' });
  for (const level of [0, 1, 2, 3, 4]) {
    const field = control<HTMLSelectElement>(root, `page.accessGuard.level.L${level}`);
    expect([...field.options].some((option) => option.value === 'captcha')).toBe(level > 0 && level < 4);
  }
  await select(control(root, 'page.accessGuard.level.L2'), 'captcha');
  expect(model.value).toEqual(rows.map((item) => item.category === 'catalog.detail' && item.level === 2
    ? { ...item, action: 'captcha' }
    : item));
});

it('uses the configured zone for a scheduled tide and preserves other categories', async () => {
  const untouched = { category: 'review.read', mode: 'normal', multiplier: 1 };
  const { root, model, valid } = mount(TideEditor, [
    { category: 'catalog.detail', mode: 'normal', multiplier: 1 }, untouched,
  ], { category: 'catalog.detail' });
  expect(valid.value).toBe(true);
  const mode = control<HTMLSelectElement>(root, 'page.accessGuard.tideMode');
  await select(mode, 'enrollment');
  expect(valid.value).toBe(false);
  await fill(control(root, 'page.accessGuard.multiplier'), '3');
  await fill(control(root, 'page.accessGuard.tideStart'), '2026-12-02T02:31:09');
  await fill(control(root, 'page.accessGuard.tideEnd'), '2026-12-01T02:31:09');
  expect(valid.value).toBe(false);
  await fill(control(root, 'page.accessGuard.tideEnd'), '2026-12-03T02:31:09');
  expect(valid.value).toBe(true);
  expect(model.value).toEqual([{
    category: 'catalog.detail', mode: 'enrollment', multiplier: 3,
    start_at: '2026-12-01T18:31:09.000Z', end_at: '2026-12-02T18:31:09.000Z',
  }, untouched]);
  await select(mode, 'normal');
  expect(model.value).toEqual([{ category: 'catalog.detail', mode: 'normal', multiplier: 1 }, untouched]);
});

it('keeps both tide instants when only the multiplier changes at a repeated hour', async () => {
  preferences.app.timezone = 'Europe/London';
  const entry = {
    category: 'catalog.detail', mode: 'enrollment', multiplier: 2,
    start_at: '2026-10-25T01:30:00Z', end_at: '2026-10-25T03:30:00Z',
  };
  const { root, model, valid } = mount(TideEditor, [entry], { category: 'catalog.detail' });
  const start = control<HTMLInputElement>(root, 'page.accessGuard.tideStart');
  expect(start.value).toMatch(/^2026-10-25T01:30/);
  await fill(control(root, 'page.accessGuard.multiplier'), '3');
  expect(valid.value).toBe(true);
  expect(model.value).toEqual([{ ...entry, multiplier: 3 }]);
});

it('reports missing and out-of-range signal fields without changing another rule', async () => {
  const untouched = { rule: 'quota', weight: 40, decay_seconds: 3600 };
  const { root, model, valid } = mount(SignalEditor, [
    { rule: 'network', weight: 2, decay_seconds: 3600 }, untouched,
  ]);
  expect(valid.value).toBe(true);
  const weight = control<HTMLInputElement>(root, 'page.accessGuard.signalWeight:page.accessGuard.rule.network');
  const decay = control<HTMLInputElement>(root, 'page.accessGuard.signalDecay:page.accessGuard.rule.network');
  await fill(weight, '');
  expect(valid.value).toBe(false);
  await fill(weight, '0');
  expect(valid.value).toBe(true);
  await fill(decay, '86401');
  expect(valid.value).toBe(false);
  await fill(decay, '90');
  expect(valid.value).toBe(true);
  expect(model.value).toEqual([{ rule: 'network', weight: 0, decay_seconds: 90 }, untouched]);
});
