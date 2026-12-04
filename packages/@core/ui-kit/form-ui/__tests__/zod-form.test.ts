import { createApp, h } from 'vue';

import { expect, test } from 'vitest';
import { z } from 'zod';

import { useVbenForm } from '../src/use-vben-form';

test('a rendered form applies Zod defaults and validates the entire array value', async () => {
  const [Form, form] = useVbenForm({
    schema: [
      {
        component: 'VbenInput',
        fieldName: 'title',
        rules: z.string().default('Initial title'),
      },
      {
        component: 'VbenInput',
        fieldName: 'labels',
        rules: z.array(z.string()).min(1, 'Choose at least one label'),
      },
    ],
    showDefaultActions: false,
  });
  const container = document.createElement('div');
  // Bind this field through the form slot so it keeps its actual array value.
  const app = createApp(() => h(Form, {}, { labels: () => h('div') }));
  app.mount(container);

  try {
    await expect(form.getValues()).resolves.toEqual({
      title: 'Initial title',
      labels: [],
    });
    expect(container.querySelector('input')?.value).toBe('Initial title');
    await expect(form.validateField('labels')).resolves.toMatchObject({
      errors: ['Choose at least one label'],
      valid: false,
    });
    await form.setFieldValue('labels', ['alpha']);
    await expect(form.validateField('labels')).resolves.toMatchObject({
      errors: [],
      valid: true,
    });
  } finally {
    app.unmount();
  }
});
