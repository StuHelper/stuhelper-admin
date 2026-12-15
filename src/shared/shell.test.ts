// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';

import { createPinia } from 'pinia';
import { createApp } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';

import { setupI18n } from '#/locales';
import AdminShell from '#/shell/AdminShell.vue';
import { preferences } from '#/stores/preferences';
import { createShellState, shellStateKey } from './shell-state';

vi.mock('./session', () => ({ useSession: () => ({ state: { value: 'loading' } }) }));
vi.mock('#/shell/CommandPalette.vue', () => ({ default: { render: () => null } }));
vi.mock('#/shell/HealthBadge.vue', () => ({ default: { render: () => null } }));
vi.mock('#/shell/SchoolSwitcher.vue', () => ({ default: { render: () => null } }));

const repoRoot = path.resolve(import.meta.dirname, '../../');

it.each([['en-US', 'left'], ['ar-EG', 'right']] as const)(
  'opens the %s mobile drawer on the %s and closes on Escape and navigation',
  async (locale, side) => {
    const media = window.matchMedia('(min-width: 0px)');
    const match = vi.spyOn(window, 'matchMedia').mockReturnValue(media);
    const previous = preferences.app.locale;
    preferences.app.locale = locale;
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: AdminShell }, { path: '/verification', component: AdminShell }],
    });
    const state = createShellState();
    state.accessMenus.value = [{ path: '/', name: 'page.framework.title' }];
    const app = createApp(AdminShell).use(createPinia()).use(router).provide(shellStateKey, state);
    const root = document.createElement('div');
    document.body.append(root);
    try {
      await setupI18n(app);
      await router.push('/?school=demo');
      app.mount(root);
      const toggle = root.querySelector<HTMLButtonElement>('header button')!;
      const dialog = () => document.querySelector<HTMLElement>(`.ant-drawer-${side}.ant-drawer-open [role="dialog"]`);
      expect(dialog()).toBeNull();
      toggle.click();
      await vi.waitFor(() => expect(dialog()?.getAttribute('aria-modal')).toBe('true'));
      expect(dialog()?.getAttribute('aria-label')).toBeTruthy();
      expect(dialog()?.querySelector('.ant-menu-item-selected a')?.getAttribute('href')).toBe('/?school=demo');
      const close = dialog()!.querySelector('button')!;
      close.focus();
      close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
      await vi.waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('false'));
      toggle.click();
      await vi.waitFor(() => expect(dialog()).toBeTruthy());
      await router.push('/verification');
      await vi.waitFor(() => expect(dialog()).toBeNull());
    } finally {
      app.unmount();
      root.remove();
      match.mockRestore();
      preferences.app.locale = previous;
    }
  },
);

describe('single-package AdminShell and build safeguards (ADMIN-SINGLE-PKG-01)', () => {
  it('removes Vben multi-package directories and uses a single TypeScript 5.9 compiler', () => {
    expect(fs.existsSync(path.join(repoRoot, 'apps'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'packages'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'internal'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'vendor'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'contracts'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'LICENSES/Vben-MIT.txt'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'LICENSES/PDFjs-Apache-2.0.txt'))).toBe(true);

    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.devDependencies.typescript).toBe('6.0.3');
    expect(pkg.dependencies['@stuhelper/sdk']).toMatch(/stuhelper-sdk-ts\.git#[0-9a-f]{40}$/);
    expect(JSON.stringify(pkg)).not.toContain('@vben/');
  });

  it('uses bundled lucide icons with accessible labels and avoids unmounting active views on locale switch', () => {
    const shellSource = fs.readFileSync(
      path.join(repoRoot, 'src/shell/AdminShell.vue'),
      'utf8',
    );
    expect(shellSource).not.toContain('IconifyIcon');
    expect(shellSource).not.toContain('ep:fold');
    expect(shellSource).not.toContain('ep:expand');
    expect(shellSource).toContain('theme-toggle');
    expect(shellSource).toContain(':aria-label="sidebarToggleLabel"');
    expect(shellSource).toContain(':aria-label="themeLabel"');
    expect(shellSource).not.toMatch(/watch\(\s*i18n\.global\.locale\s*,\s*refresh/);
  });
});

it('keeps manual scenarios separate from the default Playwright suite', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'module.json'), 'utf8'));
  const automatic = Object.values<string[]>(manifest.scenario_tests).flat();
  expect(automatic.filter((ref) => ref.startsWith('tests/')).every((ref) => ref.startsWith('tests/e2e/'))).toBe(true);
  const manual = Object.entries<string[]>(manifest.manual_scenario_tests);
  expect(manual.flatMap(([, refs]) => refs)).toHaveLength(5);
  for (const [id, refs] of manual) {
    expect(manifest.scenario_tests[id].length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref).toMatch(/^tests\/manual\/e2e\//);
      const [file, title] = ref.split('#');
      expect(fs.readFileSync(path.join(repoRoot, file!), 'utf8')).toContain(title);
    }
  }
});
