import type { Locale as AntdLocale } from 'ant-design-vue/es/locale';
import type { App } from 'vue';

import { ref, watch } from 'vue';
import { createI18n } from 'vue-i18n';

import antdAr from 'ant-design-vue/es/locale/ar_EG';
import antdEn from 'ant-design-vue/es/locale/en_US';
import antdEs from 'ant-design-vue/es/locale/es_ES';
import antdFr from 'ant-design-vue/es/locale/fr_FR';
import antdJa from 'ant-design-vue/es/locale/ja_JP';
import antdKo from 'ant-design-vue/es/locale/ko_KR';
import antdRu from 'ant-design-vue/es/locale/ru_RU';
import antdZh from 'ant-design-vue/es/locale/zh_CN';
import dayjs from 'dayjs';

import policy from '../../locale-policy.json';
import {
  applyDocumentPreferences,
  preferences,
  setLocalePreference,
  type SupportedLocale,
} from '../stores/preferences';
import { pluralIndex } from './formatting';

export type { SupportedLocale };

export const supportedLocales = Object.keys(policy.languages) as SupportedLocale[];

const antdLocales: Record<SupportedLocale, AntdLocale> = {
  'zh-CN': antdZh,
  'en-US': antdEn,
  'fr-FR': antdFr,
  'ru-RU': antdRu,
  'ja-JP': antdJa,
  'ko-KR': antdKo,
  'es-ES': antdEs,
  'ar-EG': antdAr,
};

const dayjsLoaders: Record<SupportedLocale, () => Promise<unknown>> = {
  'zh-CN': () => import('dayjs/locale/zh-cn'),
  'en-US': () => import('dayjs/locale/en'),
  'fr-FR': () => import('dayjs/locale/fr'),
  'ru-RU': () => import('dayjs/locale/ru'),
  'ja-JP': () => import('dayjs/locale/ja'),
  'ko-KR': () => import('dayjs/locale/ko'),
  'es-ES': () => import('dayjs/locale/es'),
  'ar-EG': () => import('dayjs/locale/ar'),
};

const dayjsNames: Record<SupportedLocale, string> = {
  'zh-CN': 'zh-cn',
  'en-US': 'en',
  'fr-FR': 'fr',
  'ru-RU': 'ru',
  'ja-JP': 'ja',
  'ko-KR': 'ko',
  'es-ES': 'es',
  'ar-EG': 'ar',
};

const messageLoaders = import.meta.glob<{ default: Record<string, unknown> }>('./*.json');

const loaded = new Set<SupportedLocale>();
export const antdLocale = ref<AntdLocale>(antdLocales[preferences.app.locale] ?? antdZh);

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: preferences.app.locale,
  fallbackLocale: policy.default as SupportedLocale,
  missingWarn: true,
  fallbackWarn: false,
  messages: {},
  pluralRules: Object.fromEntries(
    supportedLocales.map((locale) => [
      locale,
      (choice: number, choicesLength: number) => pluralIndex(locale, choice, choicesLength),
    ]),
  ),
});

export function $t(key: string, values?: Record<string, unknown>): string {
  return values ? i18n.global.t(key, values) : i18n.global.t(key);
}

export async function loadLocaleMessages(lang: SupportedLocale): Promise<void> {
  const tasks: Promise<unknown>[] = [dayjsLoaders[lang]()];
  if (!loaded.has(lang)) {
    const loader = messageLoaders[`./${lang}.json`];
    if (loader) {
      tasks.push(
        loader().then((mod) => {
          i18n.global.setLocaleMessage(lang, mod.default);
          loaded.add(lang);
        }),
      );
    }
  }
  await Promise.all(tasks);
}

export async function setLocale(lang: SupportedLocale): Promise<void> {
  await loadLocaleMessages(lang);
  setLocalePreference(lang);
  i18n.global.locale.value = lang;
  antdLocale.value = antdLocales[lang];
  dayjs.locale(dayjsNames[lang]);
  applyDocumentPreferences();
}

export async function setupI18n(app: App): Promise<void> {
  app.use(i18n);
  await setLocale(preferences.app.locale);
  watch(
    () => preferences.app.timezone,
    (timeZone) => {
      for (const locale of supportedLocales) {
        i18n.global.setDateTimeFormat(locale, {
          date: { year: 'numeric', month: 'short', day: 'numeric', calendar: 'gregory', timeZone },
          dateTime: {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            calendar: 'gregory',
            timeZone,
          },
        });
      }
    },
    { immediate: true },
  );
}
