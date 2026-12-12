// @vitest-environment happy-dom
import {createApp, h, nextTick, ref} from 'vue';
import {expect, it, vi} from 'vitest';
import LoadState from './LoadState.vue';

vi.mock('vue-i18n', () => ({useI18n: () => ({t: (key: string) => key})}));
vi.mock('./messages', () => ({useErrorText: () => (key: string) => key}));

it('keeps previous rows visible through append failure but clears denied rows', async () => {
  const host = document.createElement('div');
  const empty = ref(false);
  const app = createApp({render: () => h(LoadState,
    {status: 'error', error: 'network', retainRows: true, empty: empty.value},
    {default: () => 'previous row'})});
  app.mount(host);
  try {
    expect(host.textContent).toContain('network');
    expect(host.textContent).toContain('previous row');
    empty.value = true;
    await nextTick();
    expect(host.textContent).not.toContain('previous row');
  } finally {
    app.unmount();
  }
});
