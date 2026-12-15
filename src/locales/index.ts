import type { Locale as AntdLocale } from 'ant-design-vue/es/locale';
import type { App } from 'vue';

import { ref, watch } from 'vue';
import { createI18n } from 'vue-i18n';

import dayjs from 'dayjs';

import policy from '../locale-metadata.json';
import {
  preferences,
  setLocalePreference,
  type SupportedLocale,
} from '../stores/preferences';
import { pluralIndex } from './formatting';

export type { SupportedLocale };

export const supportedLocales = Object.keys(policy.languages) as SupportedLocale[];

const antdLoaders = {
  'zh-CN': () => import('ant-design-vue/es/locale/zh_CN'),
  'en-US': () => import('ant-design-vue/es/locale/en_US'),
  'fr-FR': () => import('ant-design-vue/es/locale/fr_FR'),
  'ru-RU': () => import('ant-design-vue/es/locale/ru_RU'),
  'ja-JP': () => import('ant-design-vue/es/locale/ja_JP'),
  'ko-KR': () => import('ant-design-vue/es/locale/ko_KR'),
  'es-ES': () => import('ant-design-vue/es/locale/es_ES'),
  'ar-EG': () => import('ant-design-vue/es/locale/ar_EG'),
} satisfies Record<SupportedLocale, () => Promise<{ default: AntdLocale }>>;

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
let localeSequence = 0;
export const antdLocale = ref<AntdLocale>();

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

async function loadLocaleMessages(lang: SupportedLocale) {
  const [antd, messages] = await Promise.all([
    antdLoaders[lang](),
    loaded.has(lang) ? undefined : messageLoaders[`./${lang}.json`]!(),
    dayjsLoaders[lang](),
  ]);
  return { antd: antd.default, messages };
}

export async function setLocale(lang: SupportedLocale): Promise<boolean> {
  const sequence = ++localeSequence;
  const result = await loadLocaleMessages(lang).catch(() => undefined);
  if (!result || sequence !== localeSequence) return false;

  if (result.messages) {
    i18n.global.setLocaleMessage(lang, result.messages.default);
    loaded.add(lang);
  }
  i18n.global.locale.value = lang;
  antdLocale.value = result.antd;
  dayjs.locale(dayjsNames[lang]);
  setLocalePreference(lang);
  return true;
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
