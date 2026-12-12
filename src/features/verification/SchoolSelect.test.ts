import { nextTick, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { createStandaloneApp } from '../../../tests/support/query-app';
import { ApiError } from '#/shared/api/errors';
import SchoolSelect from './SchoolSelect.vue';

const list = vi.hoisted(() => vi.fn());
vi.mock('./api', () => ({ useVerification: () => ({ list }) }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('en-US') }) }));
vi.mock('ant-design-vue', () => ({
  Select: {
    props: ['options'],
    emits: ['search', 'popupScroll'],
    template: '<div><input @input="$emit(\'search\', $event.target.value)" /><span v-for="item of options" :key="item.value">{{ item.label }}</span><button class="more" @click="$emit(\'popupScroll\', $event)"/></div>',
  },
  Alert: { template: '<div><slot name="action"/></div>' },
  Button: { template: '<button><slot/></button>' },
}));

it('debounces embedded school search and clears obsolete candidates before a retry or a denial', async () => {
  const root = document.createElement('div');
  const app = createStandaloneApp(SchoolSelect, { inputId: 'school', modelValue: '', schools: [] });
  list.mockResolvedValueOnce({ items: [{ id: 'a', name: 'Alpha' }], next: 'next' })
    .mockRejectedValueOnce(new ApiError('network'))
    .mockRejectedValueOnce(new ApiError('forbidden', false, 403))
    .mockResolvedValueOnce({ items: [{ id: 'b', name: 'Beta' }], next: '' });
  app.mount(root);
  const input = root.querySelector('input')!;
  const type = (term: string) => { input.value = term; input.dispatchEvent(new Event('input')); };
  try {
    type('a');
    type('ab');
    await vi.waitFor(() => expect(root.textContent).toContain('Alpha'));
    expect(list).toHaveBeenCalledOnce();
    root.querySelector<HTMLButtonElement>('.more')!.click();
    const retry = () => [...root.querySelectorAll('button')].find(button => button.textContent?.includes('page.common.retry'));
    await vi.waitFor(() => expect(retry()).toBeDefined());
    expect(root.textContent).toContain('Alpha');
    retry()!.click();
    await vi.waitFor(() => expect(root.textContent).not.toContain('Alpha'));
    type('b');
    await nextTick();
    expect(root.textContent).not.toContain('Alpha');
    await vi.waitFor(() => expect(root.textContent).toContain('Beta'));
    expect(list.mock.calls.map(([, , options]) => [options.q, options.after])).toEqual([
      ['ab', ''], ['ab', 'next'], ['ab', 'next'], ['b', ''],
    ]);
  } finally {
    app.unmount();
  }
});
