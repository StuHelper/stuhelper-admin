import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

test('browser locale, document direction and translated shell agree', async ({ page }, info) => {
  const { locale } = info.project.metadata;
  const direction = locale === 'ar-EG' ? 'rtl' : 'ltr';
  const { shell, preferences } = JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8'));
  await schoolSession(page);
  await page.goto(`http://127.0.0.1:18786/?lang=${locale}`);

  expect(await page.evaluate(() => ({
    language: navigator.language,
    date: new Intl.DateTimeFormat().resolvedOptions().locale,
    number: new Intl.NumberFormat().resolvedOptions().locale,
  }))).toEqual({ language: locale, date: locale, number: locale });
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.locator('html')).toHaveAttribute('dir', direction);
  await expect(page.locator('html')).toHaveCSS('direction', direction);
  await expect(page.getByTestId('shell-command-trigger')).toHaveAccessibleName(shell.command.trigger);
  await expect(page.getByRole('button', { name: preferences.language, exact: true })).toBeVisible();
});
