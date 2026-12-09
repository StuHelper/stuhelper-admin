<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/guard';

import { useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { useFormat } from '#/shared/format';

const props = defineProps<{ usage?: components['schemas']['CaptchaUsage'] }>();
const { t } = useI18n();
const id = useId();
const format = useFormat();

function count(key: keyof components['schemas']['CaptchaUsage']) {
  const value = props.usage?.[key];
  return value === undefined ? t('page.accessGuard.captcha.unavailable') : format.value.number(value);
}
</script>

<template>
  <section class="grid min-w-0 gap-3" :aria-labelledby="`${id}-title`">
    <h2 :id="`${id}-title`" class="text-lg font-semibold">{{ t('page.accessGuard.captcha.usage') }}</h2>
    <dl class="grid min-w-0 gap-3 sm:grid-cols-2">
      <div>
        <dt>{{ t('page.accessGuard.captcha.calls') }}</dt>
        <dd class="font-semibold">{{ count('calls') }}</dd>
      </div>
      <div>
        <dt>{{ t('page.accessGuard.captcha.remaining') }}</dt>
        <dd class="font-semibold">{{ count('remaining') }}</dd>
      </div>
    </dl>
  </section>
</template>
