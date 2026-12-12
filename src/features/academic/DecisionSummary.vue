<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Alert, Button, Descriptions, DescriptionsItem, Tag } from 'ant-design-vue';
import { useFormat } from '#/shared/format';
import { stateColor } from '#/shared/ui/state-color';
import { dimensions, type AdminEntry, type Task } from './api';
import { diffText } from './textDiff';

const props = defineProps<{
  entry: AdminEntry;
  teacherNames: Map<string, string>;
  targetLabel: string;
  termLabel: string;
  task?: Task;
  retrying: boolean;
}>();
const showDiff = defineModel<boolean>('showDiff', { required: true });
const emit = defineEmits<{ retry: [] }>();
const { t, te } = useI18n();
const format = useFormat();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
const proposedSegments = computed(() => {
  const current = props.entry;
  const proposed = props.task?.submission.proposed_body;
  if (!current || !proposed) return [];
  return diffText(current.input.body, proposed);
});
</script>

<template>
  <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
    <DescriptionsItem :label="t('page.moderation.contentKind')">
      {{ t(`page.moderation.kind.${entry.input.kind}`) }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.moderation.target')">
      <span class="break-words">{{ targetLabel }}</span>
    </DescriptionsItem>
    <DescriptionsItem v-if="termLabel" :label="t('page.moderation.term')">
      {{ termLabel }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.common.status')">
      <Tag :color="stateColor(entry.state)">{{ label(`page.moderation.state.${entry.state}`) }}</Tag>
      <Tag v-if="entry.featured" color="green">
        {{ t('page.moderation.featured') }}
      </Tag>
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.moderation.author')">
      {{
        entry.anonymous
          ? t('page.moderation.anonymous')
          : t('page.moderation.signed')
      }}
      · {{ entry.author_handle }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.common.revision')">
      {{ format.number(entry.revision) }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.moderation.publishedAt')">
      {{
        entry.published_at
          ? format.dateTime(entry.published_at)
          : t('page.common.notProvided')
      }}
    </DescriptionsItem>
    <DescriptionsItem
      v-if="entry.input.kind === 'course'"
      :label="t('page.moderation.teacher')"
    >
      {{
        entry.input.teacher_ids
          ?.map((id) => teacherNames.get(id) ?? id)
          .join(', ') || t('page.moderation.noTeacher')
      }}
    </DescriptionsItem>
  </Descriptions>

  <section class="rounded border p-4">
    <h3 v-if="entry.input.title" class="mb-2 text-base font-semibold">
      {{ entry.input.title }}
    </h3>
    <p class="whitespace-pre-wrap">{{ entry.input.body }}</p>
    <section v-if="task?.submission.append_id" class="mt-4">
      <h4>{{ t('page.moderation.appendForReview') }}</h4>
      <p class="whitespace-pre-wrap">{{ entry.appends?.find(item => item.id === task?.submission.append_id)?.body }}</p>
    </section>
    <div
      v-if="entry.input.kind === 'course'"
      class="mt-3 flex flex-wrap gap-2"
    >
      <Tag v-for="(name, index) in dimensions" :key="name">
        {{ t(`page.moderation.ratings.${name}.label`) }} ·
        {{
          (entry.input.ratings[index] ?? 0) > 0
            ? t(
                `page.moderation.ratings.${name}.level${entry.input.ratings[index]}`,
              )
            : t('page.moderation.unrated')
        }}
      </Tag>
    </div>
  </section>

  <section
    v-if="task?.submission.proposed_body"
    class="rounded border p-4"
  >
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-sm font-semibold">
        {{ t('page.moderation.proposedEdit') }}
      </h4>
      <Button
        size="small"
        html-type="button"
        @click="showDiff = !showDiff"
      >
        {{
          t(
            showDiff
              ? 'page.moderation.showPlain'
              : 'page.moderation.showDiff',
          )
        }}
      </Button>
    </div>
    <p v-if="showDiff" class="whitespace-pre-wrap break-words text-sm">
      <template
        v-for="(segment, index) in proposedSegments"
        :key="index"
      >
        <del
          v-if="segment.kind === 'removed'"
          class="bg-red-500/15 text-red-700 line-through dark:text-red-300"
        >{{ segment.text }}</del>
        <ins
          v-else-if="segment.kind === 'added'"
          class="bg-emerald-500/15 text-emerald-700 underline dark:text-emerald-300"
        >{{ segment.text }}</ins>
        <span v-else>{{ segment.text }}</span>
      </template>
    </p>
    <p v-else class="whitespace-pre-wrap break-words text-sm">
      {{ task.submission.proposed_body }}
    </p>
  </section>

  <Alert
    v-if="task"
    type="info"
    :message="label(`page.moderation.taskKind.${task.submission.kind}`)"
  >
    <template #description>
      <p
        v-if="task.submission.reason !== 'content_review'"
        class="whitespace-pre-wrap"
      >
        {{ task.submission.reason }}
      </p>
      <p>
        {{ t('page.moderation.category') }}:
        {{ (task.decision?.category ?? task.submission.category) ? label(`page.moderation.categories.${task.decision?.category ?? task.submission.category}`) : t('page.moderation.uncategorized') }}
      </p>
      <p v-for="(item, index) in task.submission.evidence" :key="index">
        {{ item }}
      </p>
      <p>
        {{ t('page.common.status') }}:
        {{ label(`page.moderation.taskState.${task.state}`) }}
      </p>
      <p v-if="task.decision">
        {{ label(`page.moderation.actions.${task.decision.action}`) }}
        <template v-if="task.decision.reason && task.decision.reason !== task.decision.action">
          · {{ t('page.moderation.decisionNote', { reason: task.decision.reason }) }}
        </template>
      </p>
      <Button
        v-if="task.state === 'failed'"
        class="mt-2"
        size="small"
        :loading="retrying"
        @click="emit('retry')"
      >
        {{ t('page.moderation.retryDelivery') }}
      </Button>
    </template>
  </Alert>
</template>
