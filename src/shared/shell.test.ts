// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../../');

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
