import type { Component } from 'vue';

import type { SchoolCapability } from '#/shared/ui/admin-candidates';

import { defineComponent, h } from 'vue';

export function withAdminSchool(
  capability: SchoolCapability,
  loadPage: () => Promise<{ default: Component }>,
) {
  return async () => {
    const [{ default: Page }, { default: ScopedCampus }] = await Promise.all([
      loadPage(),
      import('./ScopedCampus.vue'),
    ]);
    return defineComponent({
      inheritAttrs: false,
      setup(_props, { attrs }) {
        return () => h(ScopedCampus, { capability }, {
          default: () => h(Page, attrs),
        });
      },
    });
  };
}
