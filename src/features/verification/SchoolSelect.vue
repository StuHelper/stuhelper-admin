<script setup lang="ts">
import type { School } from './api';
import { computed, onScopeDispose, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { Alert, Button, Select } from 'ant-design-vue';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useVerification } from './api';

const props = defineProps<{ disabled?: boolean; inputId: string; modelValue: string; schools: School[] }>();
const emit = defineEmits<{ select: [school: School] }>();
const { t } = useI18n();
const api = useVerification();
const instance = useId();
const term = ref<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

const searchResults = useScopedInfiniteQuery<School>(
  s => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'verification', 'school-search', instance, term.value],
  (after, signal) => api.list('School', '/api/v1/verification/schools', { q: term.value, after, limit: 20, signal }),
);
const candidates = computed(() => term.value === undefined ? props.schools : searchResults.items.value);
const options = computed(() => candidates.value.map(school => ({ label: school.name, value: school.id })));

function search(value: string) {
  clearTimeout(timer);
  searchResults.clear();
  term.value = value.trim();
  timer = setTimeout(() => void searchResults.reload(), 250);
}

function choose(value: unknown) {
  if (props.disabled || typeof value !== 'string') return;
  const school = candidates.value.find(item => item.id === value);
  if (school) emit('select', school);
}

function more(event: Event) {
  const target = event.target;
  if (target instanceof HTMLElement && searchResults.status.value === 'ready'
    && target.scrollTop + target.clientHeight >= target.scrollHeight - 8) {
    void searchResults.loadMore();
  }
}

onScopeDispose(() => clearTimeout(timer));
</script>

<template>
  <div>
    <Select
      :id="inputId"
      :value="modelValue"
      :options="options"
      :disabled="disabled"
      :loading="searchResults.isFetching.value"
      :filter-option="false"
      show-search
      class="w-full"
      :aria-label="t('page.common.school')"
      @search="search"
      @change="choose"
      @popup-scroll="more"
    />
    <Alert v-if="searchResults.error.value" type="error" role="alert" :message="t('page.errors.unavailable')" class="mt-2">
      <template #action>
        <Button size="small" :disabled="disabled" @click="searchResults.retry">{{ t('page.common.retry') }}</Button>
      </template>
    </Alert>
  </div>
</template>
