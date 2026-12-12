<script setup lang="ts">
import type { CatalogObject } from './api';

import { computed, onScopeDispose, ref, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, AutoComplete, Button, Select } from 'ant-design-vue';

import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useErrorText } from '#/shared/ui/messages';

import { useAcademicAdmin } from './api';
const _instanceId = useId();

const props = defineProps<{
  disabled: boolean;
  editable?: boolean;
  inputId: string;
  kind: 'category' | 'class' | 'course';
  label: string;
  school: string;
  value?: string;
  values?: string[];
}>();
const emit = defineEmits<{
  denied: [];
  'update:value': [value: string];
  'update:values': [values: string[]];
}>();

const api = useAcademicAdmin();
const { t } = useI18n();
const errorText = useErrorText();
const query = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
const choices = useScopedInfiniteQuery<CatalogObject>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "DirectoryPolicySelect", "choices", _instanceId], async (after, signal) => {
  const page = await api.objects({
    after,
    include_inactive: true,
    kind: props.kind,
    limit: 30,
    q: query.value,
    school_id: props.school,
  }, signal, true);
  return { items: page.items, next: page.next ?? '' };
}, { onDenied: () => emit('denied') });

const options = computed(() => {
  const optionsByValue = new Map<string, string>();
  for (const item of choices.items.value) {
    if (item.school_id !== props.school || item.kind !== props.kind) continue;
    const value = props.kind === 'class' ? item.sports_project_code : item.name;
    if (value && !optionsByValue.has(value)) {
      optionsByValue.set(value, props.kind === 'class' ? `${item.name} · ${value}` : value);
    }
  }
  return [...optionsByValue].map(([value, label]) => ({ value, label }));
});

function open(visible: boolean) {
  if (visible && choices.status.value === 'idle' && !timer) void choices.reload();
}

function search(value: string) {
  query.value = value.trim();
  choices.clear();
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void choices.reload();
  }, 220);
}

function more(event: Event) {
  const list = event.target;
  if (
    list instanceof HTMLElement &&
    choices.status.value === 'ready' &&
    choices.next.value &&
    list.scrollTop + list.clientHeight >= list.scrollHeight - 16
  ) {
    void choices.loadMore();
  }
}

function select(value: unknown) {
  if (props.values === undefined) {
    emit('update:value', typeof value === 'string' ? value : '');
    return;
  }
  if (Array.isArray(value)) {
    emit('update:values', value.filter((item): item is string => typeof item === 'string'));
  }
}

onScopeDispose(() => clearTimeout(timer));
</script>

<template>
  <div>
    <AutoComplete
      v-if="editable"
      :id="inputId"
      :aria-label="label"
      :disabled="disabled"
      :filter-option="false"
      :maxlength="256"
      :options="options"
      :value="value"
      :virtual="false"
      class="w-full"
      @dropdown-visible-change="open"
      @focus="open(true)"
      @popup-scroll="more"
      @search="search"
      @update:value="select"
    />
    <Select
      v-else
      :id="inputId"
      :aria-label="label"
      :disabled="disabled"
      :filter-option="false"
      :loading="choices.status.value === 'loading'"
      :mode="values !== undefined ? 'multiple' : undefined"
      :options="options"
      :value="values ?? (value || undefined)"
      :virtual="false"
      allow-clear
      class="w-full"
      show-search
      @dropdown-visible-change="open"
      @focus="open(true)"
      @popup-scroll="more"
      @search="search"
      @update:value="select"
    />
    <Button
      v-if="choices.next.value"
      type="link"
      :disabled="disabled || choices.status.value === 'loading'"
      @click="choices.loadMore"
    >
      {{ t('page.common.loadMore') }}
    </Button>
    <Alert
      v-if="choices.error.value"
      class="mt-2"
      role="alert"
      :message="errorText(choices.error.value)"
      show-icon
      type="error"
    >
      <template #action>
        <Button size="small" @click="choices.reload">
          {{ t('page.common.retry') }}
        </Button>
      </template>
    </Alert>
  </div>
</template>
