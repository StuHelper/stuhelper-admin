<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { Select } from 'ant-design-vue';

import {
  fetchSchoolOptions,
  type SchoolOption,
  useSchoolScope,
} from '#/shared/school-scope';
import { useHttp, useSession } from '#/shared/session';
import { useShellState } from '#/shared/shell-state';

const { t } = useI18n();
const http = useHttp();
const session = useSession();
const { schoolId } = useSchoolScope();
const { knownSchools } = useShellState();

const options = ref<SchoolOption[]>([]);
const loading = ref(false);
const fetchedOnce = ref(false);
let controller: AbortController | undefined;

async function loadOptions(query = '') {
  if (session.state.value !== 'member') return;
  controller?.abort();
  controller = new AbortController();
  loading.value = true;
  try {
    options.value = await fetchSchoolOptions(http, query, controller.signal);
    fetchedOnce.value = true;
  } catch {
    // Gracefully stay usable when a scoped admin or test fixture does not expose school-options.
  } finally {
    loading.value = false;
  }
}

watch(
  () => session.session.value?.profile.id,
  () => {
    options.value = [];
    knownSchools.value = {};
    fetchedOnce.value = false;
  },
);

const selectOptions = computed(() => {
  const map = new Map<string, string>();
  for (const item of options.value) map.set(item.id, item.name);
  if (schoolId.value && !map.has(schoolId.value) && knownSchools.value[schoolId.value]) {
    map.set(schoolId.value, knownSchools.value[schoolId.value]!);
  }
  return [...map.entries()].map(([value, label]) => ({ label, value }));
});

const displayValue = computed(() =>
  schoolId.value && selectOptions.value.some((item) => item.value === schoolId.value)
    ? schoolId.value
    : undefined,
);

function onDropdownVisibleChange(open: boolean) {
  if (open && !fetchedOnce.value) void loadOptions();
}

function onSearch(value: string) {
  void loadOptions(value.trim());
}

function onChange(value: SelectValue) {
  schoolId.value = typeof value === 'string' ? value : '';
}
</script>

<template>
  <Select
    :value="displayValue"
    allow-clear
    show-search
    :filter-option="false"
    :loading="loading"
    :options="selectOptions"
    :placeholder="t('shell.schoolSwitcher.all')"
    :aria-label="t('shell.schoolSwitcher.label')"
    class="w-32 shrink-0 sm:w-44"
    size="small"
    data-testid="shell-school-switcher"
    @dropdown-visible-change="onDropdownVisibleChange"
    @search="onSearch"
    @change="onChange"
  />
</template>
