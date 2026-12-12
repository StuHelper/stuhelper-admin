import { expect, it } from 'vitest';
import { type Component, h, ref } from 'vue';
import { checkNumber, mountForm } from '../../../tests/support/form-page';
import SignalEditor from './SignalEditor.vue';
import RulesEditor from './RulesEditor.vue';
import TideEditor from './TideEditor.vue';

it('compares guard thresholds, signals and tide multipliers against the active policy', async () => {
  const category = 'catalog.list';
  const active = {
    signals: [{ rule: 'quota', weight: 10, decay_seconds: 3600 }],
    tides: [{ category, mode: 'exams', multiplier: 2, start_at: '2026-01-01T00:00:00Z', end_at: '2026-01-03T00:00:00Z' }],
    rules: [{ category, rule: 'quota', mode: 'shadow', thresholds: [
      { window_seconds: 60, source: 'automatic', auto_min: 2, auto_max: 20 },
      { window_seconds: 600, source: 'manual', manual_value: 7, auto_min: 2, auto_max: 20 },
    ] }],
  } as const;
  const editors = { signals: SignalEditor, tides: TideEditor, rules: RulesEditor };
  const model = ref(structuredClone(active));
  const { root, dispose } = await mountForm({ render: () => h('div', (Object.keys(editors) as (keyof typeof editors)[]).map(key =>
    h(editors[key] as Component, {
      ...(key !== 'signals' && { category }),
      ...(key === 'rules' ? { activeRules: active.rules } : { active: active[key] }),
      modelValue: model.value[key],
      'onUpdate:modelValue': (value: unknown) => { model.value = { ...model.value, [key]: value }; },
    }))) }, fetch);
  try {
    const inputs = root.querySelectorAll<HTMLInputElement>('input[type=number]');
    expect(inputs).toHaveLength(6);
    await checkNumber(inputs[0]!, 0, [-1, 0.5, 101]);
    await checkNumber(inputs[1]!, 86400, [0, 1.5, 86401]);
    await checkNumber(inputs[2]!, 10, [0, 1.5, 11]);
    await checkNumber(inputs[3]!, 1, [0, 1.5, 21, 1e15 + 1]);
    await checkNumber(inputs[4]!, 1e15, [0, 1, 2.5, 1e15 + 1]);
    await checkNumber(inputs[5]!, 1e15, [0, 1.5, 1e15 + 1]);
  } finally {
    dispose();
  }
});
