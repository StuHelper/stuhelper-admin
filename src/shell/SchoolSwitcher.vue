<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import { computed, ref, watch, onScopeDispose } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { Select } from 'ant-design-vue';

import {
  fetchSchoolOptions,
  type SchoolOption,
  useSchoolScope,
} from '#/shared/school-scope';
import { useHttp, useSession } from '#/shared/session';
import { useShellState } from '#/shared/shell-state';

const { t } = useI18n();
const router = useRouter();
const http = useHttp();
const session = useSession();
const { schoolId } = useSchoolScope();
const { knownSchools } = useShellState();

const options = ref<SchoolOption[]>([]);
const loading = ref(false);
const fetchedOnce = ref(false);
let controller: AbortController | undefined;

async function loadOptions() {
  if (session.state.value !== 'member') return;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  loading.value = true;
  try {
    const list = await fetchSchoolOptions(http, current.signal);
    if (current.signal.aborted) return;
    options.value = list;
    fetchedOnce.value = true;
  } catch {
    // Gracefully stay usable when a scoped admin or test fixture does not expose school-options.
  } finally {
    if (controller === current) loading.value = false;
  }
}

watch(
  () => session.session.value?.profile.id,
  () => {
    controller?.abort();
    options.value = [];
    knownSchools.value = {};
    fetchedOnce.value = false;
  },
);

onScopeDispose(() => controller?.abort());
watch([schoolId, session.state], ([id, state]) => {
  if (id && state === 'member' && !knownSchools.value[id] && !fetchedOnce.value && !loading.value) void loadOptions();
}, { immediate: true });

const selectOptions = computed(() => {
  const map = new Map<string, string>();
  for (const item of options.value) map.set(item.id, item.name);
  if (schoolId.value && !map.has(schoolId.value) && knownSchools.value[schoolId.value]) {
    map.set(schoolId.value, knownSchools.value[schoolId.value]!);
  }
  return [...map.entries()].map(([value, label]) => ({ label, value }));
});

const displayValue = computed(() => schoolId.value || undefined);

function onDropdownVisibleChange(open: boolean) {
  if (open && !loading.value && !fetchedOnce.value) void loadOptions();
}

function onChange(value: SelectValue) {
  // Keep the controlled select on the committed route until navigation guards agree.
  const school = typeof value === 'string' ? value.trim() : '';
  const { query, hash } = router.currentRoute.value;
  void router.replace({ query: { ...query, school: school || undefined }, hash });
}
</script>

<template>
  <Select
    :value="displayValue"
    allow-clear
    show-search
    option-filter-prop="label"
    :loading="loading"
    :options="selectOptions"
    :placeholder="t('shell.schoolSwitcher.all')"
    :aria-label="t('shell.schoolSwitcher.label')"
    class="w-32 shrink-0 sm:w-44"
    size="small"
    data-testid="shell-school-switcher"
    @dropdown-visible-change="onDropdownVisibleChange"
    @change="onChange"
  />
</template>
