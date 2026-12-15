import { createApp, h } from 'vue';
import { expect, it, vi } from 'vitest';

import MutationAlert from './MutationAlert.vue';

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

it('asks for verification without offering a retry for an unrecognized receipt', () => {
  const host = document.createElement('div');
  const app = createApp({ render: () => h(MutationAlert, {
    busy: false, uncertain: true, error: 'write_response_unrecognized',
  }) });
  app.mount(host);
  try {
    expect(host.textContent).toContain('page.errors.write_response_unrecognized');
    expect(host.querySelector('button')).toBeNull();
  } finally {
    app.unmount();
  }
});
