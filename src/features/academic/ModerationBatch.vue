<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Button, Card, Form, FormItem, List, ListItem, Select, Space, Tag } from 'ant-design-vue';
import { ApiError } from '#/shared/api/errors';
import { useScopedQuery, type useMutation } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { useAcademicAdmin, type BatchPreview, type BatchRequest, type Decision, type Task } from './api';

const props = defineProps<{ batch: ReturnType<typeof useMutation>; tasks: Task[] }>();
const chosen = defineModel<string[]>('chosen', { required: true });
const emit = defineEmits<{ changed: [] }>();
const { t, te } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const api = useAcademicAdmin();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
// Batch decisions: preview each item first, then apply with the preview token.
const batchAction = ref<Decision['action']>('hide');
interface BatchTarget {
  action: Decision['action'];
  title: string;
}
function describeBatch(result: BatchPreview, targets: Map<string, BatchTarget>) {
  return result.items.map((item) => ({ ...item, target: targets.get(item.id) }));
}
const completed = shallowRef<ReturnType<typeof describeBatch>>();
const preview = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationView", "preview"], async (signal) => {
  const { value: action } = batchAction;
  const selection = chosen.value.map((id) => {
    const task = props.tasks.find((item) => item.id === id);
    if (task?.state !== 'waiting' || ['teacher_homepage', 'community_post', 'community_comment', 'boya_material'].includes(task.content_kind ?? '')) {
      throw new ApiError('invalid_input');
    }
    return { id, revision: task.revision, objectId: task.submission.object_id };
  });
  const items: BatchRequest['items'] = [];
  const targets = new Map<string, BatchTarget>();
  for (const { id, revision, objectId } of selection) {
    const entry = await api.entry(objectId, signal);
    signal.throwIfAborted();
    items.push({
      id,
      revision,
      decision: { object_id: entry.id, revision: entry.revision, action },
    });
    targets.set(id, { action, title: entry.input.title || entry.id });
  }
  const result = await api.previewBatch({ items }, crypto.randomUUID(), signal);
  return {
    request: { items, preview_token: result.preview_token },
    rows: describeBatch(result, targets),
    targets,
  };
});
const previewing = computed(() => preview.status.value === 'loading');
const batchRows = computed(() => completed.value ?? preview.data.value?.rows);
watch([chosen, batchAction], () => {
  preview.clear();
  completed.value = undefined;
  props.batch.dismiss();
}, { flush: 'sync' });
async function applyBatch() {
  const draft = preview.data.value;
  if (!draft) return;
  await props.batch.run('batch', draft.request, async (value, key) => {
    const result = await api.applyBatch(value, key);
    if (preview.data.value !== draft) return;
    chosen.value = [];
    await nextTick();
    completed.value = describeBatch(result, draft.targets);
    emit('changed');
  });
}
</script>

<template>
  <Card
    v-if="chosen.length > 0 || completed"
    :bordered="false"
    :title="t('page.moderation.batchTitle')"
  >
    <p class="text-muted-foreground mb-4 text-sm">
      {{
        t('page.moderation.batchHint', {
          count: format.number(chosen.length),
        })
      }}
    </p>
    <Form layout="vertical">
      <FormItem :label="t('page.moderation.action')" html-for="moderationview-field-5">
        <Select
          id="moderationview-field-5"
          v-model:value="batchAction"
          :disabled="batch.busy.value || batch.uncertain.value"
          :options="
            [
              'publish',
              'hide',
              'restore',
              'delete',
              'feature',
              'unfeature',
              'dismiss',
            ].map((value) => ({
              value,
              label: t(`page.moderation.actions.${value}`),
            }))
          "
        />
      </FormItem>
    </Form>
    <p v-if="preview.error.value" class="text-destructive mb-2" role="alert">
      {{ errorText(preview.error.value) }}
    </p>
    <List
      v-if="batchRows"
      size="small"
      bordered
      class="mb-4"
      :data-source="batchRows"
    >
      <template #renderItem="{ item }">
        <ListItem>
          <div class="flex w-full min-w-0 flex-wrap items-center gap-2">
            <div class="w-full min-w-0 break-words md:w-auto md:min-w-36 md:flex-1">
              <div v-if="item.target">{{ item.target.title }}</div>
              <span class="font-mono text-xs">{{ item.id }}</span>
            </div>
            <Tag v-if="item.target" class="max-w-full whitespace-normal">
              {{ t(`page.moderation.actions.${item.target.action}`) }}
            </Tag>
            <Tag :color="item.code ? 'red' : 'green'" class="max-w-full whitespace-normal">
              {{ label(`page.moderation.batchState.${item.state}`) }}
            </Tag>
            <span v-if="item.code" class="text-destructive break-words text-sm">{{ errorText(item.code) }}</span>
          </div>
        </ListItem>
      </template>
    </List>
    <MutationAlert
      :busy="batch.busy.value"
      :error="batch.error.value"
      :uncertain="batch.uncertain.value"
      @retry="batch.retry"
    />
    <Space class="mt-4" wrap>
      <Button
        :loading="previewing"
        :disabled="
          batch.busy.value ||
          batch.uncertain.value ||
          chosen.length === 0
        "
        @click="preview.reload"
      >
        {{ t('page.moderation.previewBatch') }}
      </Button>
      <Button
        v-if="preview.data.value"
        type="primary"
        :loading="batch.busy.value"
        :disabled="batch.busy.value || batch.uncertain.value"
        @click="applyBatch"
      >
        {{ t('page.moderation.applyBatch') }}
      </Button>
      <Button
        :disabled="batch.busy.value || batch.uncertain.value"
        @click="chosen = []"
      >
        {{ t('page.common.cancel') }}
      </Button>
    </Space>
  </Card>
</template>
