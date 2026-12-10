<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import type { Candidate, CandidateKind, SchoolCapability } from './admin-candidates';

import { computed, inject, onScopeDispose, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Select } from 'ant-design-vue';

import { ApiError } from '#/shared/api/errors';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { sessionKey, useHttp } from '#/shared/session';

import { createCandidateControl, loadCandidates, loadSchoolCandidates, matchesLabel } from './admin-candidates';
import { useErrorText } from './messages';
const _instanceId = useId();

const props = defineProps<{
  allowClear?: boolean;
  allowedValues?: readonly string[];
  capability?: SchoolCapability;
  disabled?: boolean;
  inputId: string;
  kind: CandidateKind;
  modelValue?: string | string[];
  multiple?: boolean;
  placeholder?: string;
}>();
const emit = defineEmits<{
  'update:modelValue': [selection: string | string[]];
}>();

const { t, te } = useI18n();
const errorText = useErrorText();
const http = useHttp();
const session = inject(sessionKey, undefined);
const term = shallowRef('');
const opened = shallowRef(false);
const selectedLabels = shallowRef<Candidate[]>([]);
const control = createCandidateControl();
let typing: ReturnType<typeof setTimeout> | undefined;

const namedModules: Record<string, string> = {
  'campus-adapters': 'page.candidates.modules.campus-adapters',
  favorites: 'page.candidates.modules.favorites',
  groups: 'page.groups.title',
  guard: 'page.accessGuard.title',
  identity: 'page.candidates.modules.identity',
  'information-query': 'page.menu.lookup',
  media: 'page.candidates.modules.media',
  notifications: 'page.candidates.modules.notifications',
  profiles: 'page.candidates.modules.profiles',
  search: 'page.candidates.modules.search',
  'storage-bhpan': 'page.candidates.modules.storage-bhpan',
  'storage-contribution': 'page.contribution.title',
};
function moduleLabel(id: string) {
  const key = namedModules[id] ?? `page.audit.sources.${id}`;
  return te(key) ? t(key) : undefined;
}

const candidates = useScopedInfiniteQuery<Candidate>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "shared", "ui", "AdminCandidateSelect", "candidates", _instanceId], async (cursor, signal) => {
  if (props.kind === 'school') {
    if (!props.capability) throw new ApiError('invalid_input');
    const { items } = await loadSchoolCandidates(http, props.capability, signal);
    return { items, next: '' };
  }
  return loadCandidates(http, props.kind, term.value, cursor, signal, moduleLabel, props.allowedValues);
}, { onDenied: () => {
  selectedLabels.value = [];
  control.clear();
  emit('update:modelValue', props.multiple ? [] : '');
} });

const isLocal = computed(() => props.kind === 'module' || props.kind === 'school');
const options = computed(() => {
  const available = isLocal.value
    ? candidates.items.value.filter((item) => matchesLabel(item.label, term.value))
    : candidates.items.value;
  return [...new Map(available.map((item) => [item.value, item])).values()];
});

const selectedValues = computed(() => Array.isArray(props.modelValue)
  ? props.modelValue
  : (props.modelValue ? [props.modelValue] : []));
const selected = computed(() => selectedValues.value.map((value) => {
  const option = candidates.items.value.find((item) => item.value === value) ??
    selectedLabels.value.find((item) => item.value === value);
  return option ?? { value, label: t('page.candidates.unavailable') };
}));
const displayOptions = computed(() => control.options(options.value));
const selectValue = computed<SelectValue | undefined>(() => {
  const values = control.options(selected.value);
  return props.multiple ? values : values[0];
});

function choose(value: SelectValue) {
  const entries = Array.isArray(value) ? value : (value === undefined ? [] : [value]);
  const values: string[] = [];
  const current = [...options.value, ...selected.value];
  for (const entry of entries) {
    if (entry && typeof entry === 'object' && typeof entry.value === 'string') {
      const target = control.identify(entry.value, current);
      if (target) values.push(target);
    }
  }
  selectedLabels.value = current
    .filter(({ value: key }) => values.includes(key));
  emit('update:modelValue', props.multiple ? values : (values[0] ?? ''));
}

function search(value: string) {
  term.value = value.trim();
  if (isLocal.value) return;
  candidates.clear();
  clearTimeout(typing);
  typing = setTimeout(() => { void candidates.reload(); }, 250);
}

function more(event: Event) {
  const list = event.target;
  if (
    list instanceof HTMLElement &&
    candidates.status.value === 'ready' &&
    candidates.next.value &&
    list.scrollTop + list.clientHeight >= list.scrollHeight - 16
  ) {
    void candidates.loadMore();
  }
}

function open(visible: boolean) {
  opened.value = visible;
  if (!visible) return;
  term.value = '';
  clearTimeout(typing);
  void candidates.reload();
}

watch(
  [() => props.kind, () => props.capability, () => session?.session.value?.profile.id],
  () => {
    clearTimeout(typing);
    term.value = '';
    selectedLabels.value = [];
    control.clear();
    candidates.clear();
  },
  { flush: 'sync' },
);
onScopeDispose(() => clearTimeout(typing));
</script>

<template>
  <div>
    <Select
      :id="inputId"
      :value="selectValue"
      :options="displayOptions"
      :mode="multiple ? 'multiple' : undefined"
      :aria-label="placeholder"
      :placeholder="placeholder"
      :allow-clear="allowClear"
      :disabled="disabled"
      :loading="candidates.status.value === 'loading'"
      :filter-option="false"
      label-in-value
      show-search
      class="w-full"
      @change="choose"
      @dropdown-visible-change="open"
      @popup-scroll="more"
      @search="search"
    />
    <Button
      v-if="opened && candidates.next.value && options.length < 6"
      type="link"
      :loading="candidates.status.value === 'loading'"
      @mousedown.prevent
      @click="candidates.loadMore"
    >
      {{ t('page.common.loadMore') }}
    </Button>
    <Alert
      v-if="candidates.error.value"
      class="mt-2"
      role="alert"
      :message="errorText(candidates.error.value)"
      show-icon
      type="error"
    >
      <template #action>
        <Button size="small" @click="candidates.reload">
          {{ t('page.common.retry') }}
        </Button>
      </template>
    </Alert>
  </div>
</template>
