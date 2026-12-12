<script setup lang="ts">
import { useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Button, Collapse, CollapsePanel, Space, Timeline, TimelineItem } from 'ant-design-vue';
import { useScopedQuery, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import { pageSize, useAcademicAdmin, type AdminEntry } from './api';
import { diffText } from './textDiff';

const props = defineProps<{ entry: AdminEntry }>();
const showDiff = defineModel<boolean>('showDiff', { required: true });
const { t, te } = useI18n();
const format = useFormat();
const api = useAcademicAdmin();
const _instanceId = useId();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
const related = useScopedQuery(
  s => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'academic', 'related', _instanceId, props.entry.id],
  signal => api.tasks({ school_id: props.entry.school_id, object_id: props.entry.id, limit: 100 }, signal),
);
const versions = useScopedInfiniteQuery(
  s => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'academic', 'versions', _instanceId, props.entry.id],
  async (before, signal) => {
    const rows = await api.history(
      props.entry.id,
      { ...(before ? { before } : {}), limit: pageSize },
      signal,
    );
    const last = rows.at(-1);
    return {
      items: rows,
      next: rows.length === pageSize && last ? String(last.revision) : '',
    };
  },
);
function versionSegments(index: number, versionBody: string) {
  const older = versions.items.value[index + 1]?.input.body;
  if (older !== undefined) return diffText(older, versionBody);
  return [];
}

watch(() => props.entry, () => {
  void related.reload();
  void versions.reload();
}, { immediate: true });
</script>

<template>
  <Collapse ghost>
    <CollapsePanel
      key="history"
      :header="t('page.moderation.objectHistory')"
    >
      <LoadState
        :status="related.status.value"
        :error="related.error.value"
        :empty="(related.data.value ?? []).length === 0"
        @retry="related.reload"
      >
        <Timeline>
          <TimelineItem v-for="item in related.data.value" :key="item.id">
            <p>
              {{
                label(`page.moderation.taskKind.${item.submission.kind}`)
              }}
              · {{ label(`page.moderation.taskState.${item.state}`) }} ·
              {{ format.dateTime(item.updated_at) }}
            </p>
            <p class="text-muted-foreground text-sm">
              {{
                item.decision
                  ? (item.decision.reason && item.decision.reason !== item.decision.action
                    ? item.decision.reason
                    : label(`page.moderation.actions.${item.decision.action}`))
                  : (item.submission.reason === 'content_review' ? '' : item.submission.reason)
              }}
            </p>
          </TimelineItem>
        </Timeline>
      </LoadState>
    </CollapsePanel>
    <CollapsePanel key="versions" :header="t('page.moderation.versions')">
      <LoadState
        retain-rows :status="versions.status.value"
        :error="versions.error.value"
        :empty="versions.items.value.length === 0"
        @retry="versions.retry"
      >
        <div v-if="versions.items.value.length > 0" class="mb-2 flex justify-end">
          <Button size="small" html-type="button" @click="showDiff = !showDiff">
            {{
              t(
                showDiff
                  ? 'page.moderation.showPlain'
                  : 'page.moderation.showDiff',
              )
            }}
          </Button>
        </div>
        <article
          v-for="(version, index) in versions.items.value"
          :key="version.revision"
          class="mb-3 rounded border p-3"
        >
          <p class="text-sm font-semibold">
            {{
              t('page.common.revisionValue', {
                value: format.number(version.revision),
              })
            }}<template v-if="version.change_origin">
              ·
              {{
                label(`page.moderation.changeOrigin.${version.change_origin}`)
              }}
            </template>
          </p>
          <p v-if="version.input.title">{{ version.input.title }}</p>
          <p
            v-if="showDiff && versionSegments(index, version.input.body).length > 0"
            class="whitespace-pre-wrap break-words text-sm"
          >
            <template
              v-for="(segment, segIndex) in versionSegments(index, version.input.body)"
              :key="segIndex"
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
            {{ version.input.body }}
          </p>
          <p
            v-if="version.change_reason"
            class="text-muted-foreground text-sm"
          >
            {{ version.change_reason }}
          </p>
        </article>
        <Space wrap>
          <Button
            v-if="versions.next.value"
            size="small"
            :loading="versions.appending.value"
            @click="() => versions.loadMore()"
          >
            {{ t('page.moderation.olderVersions') }}
          </Button>
          <Button
            v-if="versions.items.value.length > pageSize"
            size="small"
            :disabled="versions.status.value === 'loading'"
            @click="() => versions.reload()"
          >
            {{ t('page.moderation.latestVersions') }}
          </Button>
        </Space>
      </LoadState>
    </CollapsePanel>
  </Collapse>
</template>
