import dayjs from 'dayjs';
import { expect, it, vi } from 'vitest';

import { preferences } from '../stores/preferences';
import { antdLocale, i18n, setLocale } from './index';

let releaseFrench: () => void;
const french = new Promise<void>((resolve) => { releaseFrench = resolve; });
vi.mock('dayjs/locale/fr', async (original) => {
  await french;
  return original();
});
vi.mock('dayjs/locale/ja', () => { throw new Error('chunk unavailable'); });

function expectArabic() {
  expect(i18n.global.locale.value).toBe('ar-EG');
  expect(antdLocale.value?.locale).toBe('ar');
  expect(dayjs.locale()).toBe('ar');
  expect(preferences.app.locale).toBe('ar-EG');
  expect(localStorage.getItem('stuhelper-admin:prefs:locale')).toBe('ar-EG');
  expect(document.documentElement.lang).toBe('ar-EG');
  expect(document.documentElement.dir).toBe('rtl');
}

it('commits only the latest language when French finishes after Arabic', async () => {
  const slow = setLocale('fr-FR');
  const latest = await setLocale('ar-EG');
  releaseFrench();
  const stale = await slow;
  expectArabic();
  expect(latest).toBe(true);
  expect(stale).toBe(false);
});

it('keeps the working language when a locale chunk fails', async () => {
  await setLocale('ar-EG');
  await expect(setLocale('ja-JP')).resolves.toBe(false);
  expectArabic();
});
