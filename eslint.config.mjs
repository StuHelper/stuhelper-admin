import js from '@eslint/js';
import i18n from '@intlify/eslint-plugin-vue-i18n';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import jsonc from 'eslint-plugin-jsonc';
import vue from 'eslint-plugin-vue';

export default defineConfigWithVueTs(
  {
    ignores: [
      'dist/**',
      '.tools/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'public/mockServiceWorker.js',
      'src/api/contribution.ts',
      'src/api/custody.ts',
      'tests/**',
    ],
  },
  js.configs.recommended,
  ...vue.configs['flat/essential'],
  vueTsConfigs.recommended,
  ...jsonc.configs['flat/recommended-with-json'],
  ...i18n.configs['flat/base'],
  {
    settings: {
      'vue-i18n': {
        localeDir: './src/locales/*.json',
        messageSyntaxVersion: '^11.0.0',
      },
    },
    rules: {
      '@intlify/vue-i18n/no-missing-keys': 'error',
      '@intlify/vue-i18n/valid-message-syntax': 'error',
      'jsonc/no-dupe-keys': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        URL: 'readonly',
      },
    },
  },
  {
    files: ['src/locales/*.json'],
    rules: {
      'no-irregular-whitespace': 'off',
    },
  },
  {
    files: ['src/shared/api/schemas/*.ts'],
    rules: {
      'no-control-regex': 'off',
    },
  },
  {
    files: ['src/**/*.vue'],
    rules: {
      '@intlify/vue-i18n/no-raw-text': [
        'error',
        {
          attributes: {
            '/.*/': ['title', 'description', 'sub-title', 'aria-label', 'placeholder', 'alt'],
          },
          ignorePattern: String.raw`^[0-9\s/·:⌘KkAaRrJj+]*$`,
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: String.raw`Literal[value=/[\u4e00-\u9fff]/]`,
          message: 'Use a locale message for user-facing text.',
        },
      ],
      'vue/multi-word-component-names': ['error', { ignores: ['App'] }],
    },
  },
  {
    files: ['**/*.test.ts', '**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
