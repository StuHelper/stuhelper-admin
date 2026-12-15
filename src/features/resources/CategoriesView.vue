<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Category, CategoryWrite, Field } from './api';

import { computed, onMounted, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Checkbox, Drawer, Form, FormItem, Select, Space, Switch, Table, Tag } from 'ant-design-vue';

import { snapshot } from '#/shared/api/mutation';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useOptionalRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { localName, useResourcesApi } from './api';
import NamesInput from './NamesInput.vue';

/**
 * Resource categories and their fields. Pages filter and group by these
 * fields, so a category never needs code changes; stable ids keep old
 * resources readable after a rename.
 */
const { t, locale } = useI18n();
const confirm = useConfirm();
const api = useResourcesApi();
const save = useMutation();
const categories = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "resources", "CategoriesView", "categories"], (signal) => api.categories(signal, true));
const categoryParam = useOptionalRouteQuery('category', '');
const editing = ref(false);
const existing = ref(false);
const id = ref('');
const form = ref<CategoryWrite>(blank());
const original = ref<CategoryWrite>(blank());
const originalField = (key: string) => original.value.fields.find(field => field.key === key);
const baseline = ref('');
const success = ref('');
const dirty = computed(() => editing.value && JSON.stringify([id.value, form.value]) !== baseline.value);

function blank(): CategoryWrite {
  return { revision: 0, names: {}, enabled: true, order: 0, fields: [], group_by: '' };
}
async function edit(category?: Category) {
  if (dirty.value && !(await confirm(t('page.common.leaveUnsaved')))) return;
  save.dismiss();
  existing.value = !!category;
  id.value = category?.id ?? crypto.randomUUID();
  form.value = category ? { revision: category.revision, names: { ...category.names }, enabled: category.enabled, order: category.order, fields: snapshot(category.fields), group_by: category.group_by } : blank();
  original.value = snapshot(form.value);
  baseline.value = JSON.stringify([id.value, form.value]);
  success.value = '';
  editing.value = true;
  categoryParam.value = category?.id ?? '';
}

watch([() => categories.data.value, categoryParam], ([list, targetId]) => {
  if (!list || !targetId || editing.value) return;
  const match = list.find((item) => item.id === targetId);
  if (match) edit(match);
}, { immediate: true });

const validForm = computed(() => {
  if (!id.value || !form.value.names['zh-CN']?.trim()) return false;
  if (!Number.isSafeInteger(form.value.order) || form.value.order < 0 || form.value.order > 10000) return false;
  const seenKeys = new Set<string>();
  for (const field of form.value.fields) {
    const key = field.key.trim();
    if (!key || seenKeys.has(key) || !field.names['zh-CN']?.trim()) return false;
    seenKeys.add(key);
    if (
      field.kind === 'integer' &&
      (typeof field.min !== 'number' || typeof field.max !== 'number' ||
        !Number.isSafeInteger(field.min) || !Number.isSafeInteger(field.max) ||
        field.min < -1000000000 || field.max > 1000000000 || field.min > field.max)
    ) {
      return false;
    }
    if (field.kind === 'text' && (typeof field.max_length !== 'number' || !Number.isSafeInteger(field.max_length) ||
        field.max_length < 1 || field.max_length > 1000)) return false;
    if (field.kind === 'choice') {
      const options = field.options ?? [];
      if (options.length === 0) return false;
      const seenOptions = new Set<string>();
      for (const option of options) {
        const optionId = option.id.trim();
        if (!optionId || seenOptions.has(optionId) || !option.names['zh-CN']?.trim()) {
          return false;
        }
        seenOptions.add(optionId);
      }
    }
  }
  return true;
});
async function close() {
  if (save.busy.value || save.uncertain.value || (dirty.value && !(await confirm(t('page.common.leaveUnsaved'))))) return;
  editing.value = false;
  categoryParam.value = '';
}
useLeaveGuard(() => (dirty.value || save.busy.value || save.uncertain.value ? t(save.uncertain.value ? 'page.common.leaveUncertain' : 'page.common.leaveUnsaved') : ''));
onMounted(categories.reload);

function addField() {
  form.value.fields.push({ key: 'field_' + crypto.randomUUID().replaceAll('-', ''), names: {}, kind: 'text', required: false, filterable: false, groupable: false, max_length: 200 });
}
// Changing the kind keeps only the limits that apply to it.
function changeKind(field: Field) {
  delete field.min;
  delete field.max;
  delete field.options;
  delete field.max_length;
  if (field.kind === 'text') field.max_length = 200;
  if (field.kind === 'integer') {
    field.min = -1_000_000_000;
    field.max = 1_000_000_000;
  }
  if (field.kind === 'choice') {
    field.options = [];
    addOption(field);
  }
}
function addOption(field: Field) {
  field.options?.push({ id: crypto.randomUUID(), names: {} });
}
function removeField(index: number) {
  if (form.value.fields[index]?.key === form.value.group_by) form.value.group_by = '';
  form.value.fields.splice(index, 1);
}

async function submit() {
  if (!validForm.value) return;
  const payload = snapshot(form.value);
  for (const field of payload.fields) {
    if (typeof field.min !== 'number') delete field.min;
    if (typeof field.max !== 'number') delete field.max;
  }
  if (!payload.fields.some((field) => field.key === payload.group_by && field.groupable)) payload.group_by = '';
  const result = await save.run(`category:${id.value}`, payload, (value, key) => api.putCategory(id.value, value, key));
  if (result) saved(result);
}
async function retry() {
  const result = await save.retry();
  // The retried request returns the saved category.
  if (result) saved(result as Category);
}
function saved(result: Category) {
  existing.value = true;
  form.value.revision = result.revision;
  original.value = snapshot(form.value);
  baseline.value = JSON.stringify([id.value, form.value]);
  categoryParam.value = result.id;
  success.value = t('page.common.saved');
  void categories.reload();
}

const columns = computed(() => [
  { key: 'name', title: t('page.resources.categoryName') },
  { dataIndex: 'order', key: 'order', title: t('page.resources.order') },
  { key: 'fields', title: t('page.resources.fields') },
  { key: 'enabled', title: t('page.common.status') },
  { key: 'action', title: t('page.common.operation') },
]);
// Ant Design Vue types table rows as Record<string, any>; each row comes from this page's typed data source.
</script>

<template>
  <AdminPage :title="t('page.resources.categoriesTitle')" :description="t('page.resources.categoriesIntro')">
    <template #extra>
      <Button type="primary" @click="edit()">{{ t('page.resources.newCategory') }}</Button>
    </template>
    <Card :bordered="false">
      <LoadState :status="categories.status.value" :error="categories.error.value" :empty="(categories.data.value ?? []).length === 0" @retry="categories.reload">
        <Table :columns="columns" :data-source="categories.data.value" :pagination="false" row-key="id" size="middle" :scroll="{ x: 640 }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'name'">{{ localName(record.names, locale) }}</template>
            <template v-else-if="column.key === 'fields'">{{ record.fields.map((field: Field) => localName(field.names, locale) || t('page.common.notProvided')).join(', ') }}</template>
            <template v-else-if="column.key === 'enabled'"><Tag :color="record.enabled ? 'green' : 'default'">{{ t(record.enabled ? 'page.resources.enabled' : 'page.resources.disabled') }}</Tag></template>
            <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="edit(record as Category)">{{ t('page.common.edit') }}</Button></template>
          </template>
        </Table>
      </LoadState>
    </Card>

    <Drawer :open="editing" :width="760" :title="t(existing ? 'page.resources.editCategory' : 'page.resources.newCategory')" :mask-closable="false" @close="close">
      <Form layout="vertical" @submit.prevent="submit">
        <fieldset class="flex flex-col gap-2" :disabled="save.busy.value || save.uncertain.value">
          <div class="grid gap-4 md:grid-cols-2">
            <FormItem :label="t('page.resources.order')" html-for="categoriesview-field-2">
              <NumericDraft :before="original.order" id="categoriesview-field-2" v-model:value="form.order" :minimum="0" :maximum="10000" class="w-full" />
            </FormItem>
            <FormItem :label="t('page.resources.enabled')" html-for="categoriesview-field-3">
              <Switch id="categoriesview-field-3" v-model:checked="form.enabled" />
            </FormItem>
          </div>
          <NamesInput v-model="form.names" />
          <h3 class="mt-4 font-semibold">{{ t('page.resources.fields') }}</h3>
          <Card v-for="(field, index) in form.fields" :key="index" size="small" class="mb-3">
            <div class="grid gap-4 md:grid-cols-2">
              <FormItem :label="t('page.resources.fieldKind')">
                <Select v-model:value="field.kind" :options="(['text', 'integer', 'choice'] as const).map((value) => ({ value, label: t(`page.resources.fieldKinds.${value}`) }))" @change="changeKind(field)" @keydown.esc="stopExpandedSelectEscape" />
              </FormItem>
            </div>
            <NamesInput v-model="field.names" />
            <Space class="my-3" wrap>
              <Checkbox v-model:checked="field.required">{{ t('page.resources.required') }}</Checkbox>
              <Checkbox v-model:checked="field.filterable">{{ t('page.resources.filterable') }}</Checkbox>
              <Checkbox v-model:checked="field.groupable">{{ t('page.resources.groupable') }}</Checkbox>
            </Space>
            <div v-if="field.kind === 'integer'" class="grid gap-4 md:grid-cols-2">
              <FormItem :label="t('page.resources.min')"><NumericDraft :before="originalField(field.key)?.min" :invalid="field.max != null && field.min != null && field.min > field.max" :aria-label="t('page.resources.min')" v-model:value="field.min" :minimum="-1000000000" :maximum="1000000000" class="w-full" /></FormItem>
              <FormItem :label="t('page.resources.max')"><NumericDraft :before="originalField(field.key)?.max" :invalid="field.max != null && field.min != null && field.min > field.max" :aria-label="t('page.resources.max')" v-model:value="field.max" :minimum="-1000000000" :maximum="1000000000" class="w-full" /></FormItem>
            </div>
            <FormItem v-if="field.kind === 'text'" :label="t('page.resources.maxLength')">
              <NumericDraft :before="originalField(field.key)?.max_length" v-model:value="field.max_length" :minimum="1" :maximum="1000" />
            </FormItem>
            <div v-if="field.kind === 'choice'" class="flex flex-col gap-2">
              <h4 class="font-semibold">{{ t('page.resources.options') }}</h4>
              <Card v-for="(option, optionIndex) in field.options" :key="optionIndex" size="small">
                <NamesInput v-model="option.names" />
                <Button class="mt-2" size="small" danger @click="field.options?.splice(optionIndex, 1)">{{ t('page.resources.removeOption') }}</Button>
              </Card>
              <Button size="small" :disabled="(field.options?.length ?? 0) >= 100" @click="addOption(field)">{{ t('page.resources.addOption') }}</Button>
            </div>
            <Button class="mt-3" danger @click="removeField(index)">{{ t('page.resources.removeField') }}</Button>
          </Card>
          <Button :disabled="form.fields.length >= 20" @click="addField">{{ t('page.resources.addField') }}</Button>
          <FormItem class="mt-4" :label="t('page.resources.groupBy')" html-for="categoriesview-field-4">
            <Select id="categoriesview-field-4" v-model:value="form.group_by" :options="[{ value: '', label: t('page.resources.noGrouping') }, ...form.fields.filter((field) => field.groupable && field.key).map((field) => ({ value: field.key, label: localName(field.names, locale) || t('page.common.notProvided') }))]" @keydown.esc="stopExpandedSelectEscape" />
          </FormItem>
        </fieldset>
        <MutationAlert :busy="save.busy.value" :error="save.error.value" :uncertain="save.uncertain.value" :success="success" @retry="retry" />
        <Space class="mt-4">
          <Button type="primary" html-type="submit" :loading="save.busy.value" :disabled="save.uncertain.value || !validForm">{{ t('page.common.save') }}</Button>
        </Space>
      </Form>
    </Drawer>
  </AdminPage>
</template>
