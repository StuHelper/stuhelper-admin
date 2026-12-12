<script setup lang="ts">
import { Alert, Button, Descriptions, DescriptionsItem, Popconfirm, Tag } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '#/shared/format';
import type { ReviewSite, ReviewTeacherSummary, SiteDecisionInput } from './matchingApi';

const props = defineProps<{
  activeSite: ReviewSite;
  canWrite: boolean;
  locked: boolean;
  reasonText: (reason: string) => string;
}>();
const selectedTeacher = defineModel<ReviewTeacherSummary>('selectedTeacher');
const emit = defineEmits<{ select: [teacher: ReviewTeacherSummary]; decide: [action: SiteDecisionInput['action']] }>();
const { t } = useI18n();
const format = useFormat();
function confirmText(action: SiteDecisionInput['action']) {
  return t(`page.teacherHomepage.match.confirm.${action}`, {
    site: props.activeSite.name ?? '',
    ...(action === 'bind' ? { teacher: selectedTeacher.value?.name ?? '' } : {}),
  });
}
</script>

<template>
  <Descriptions bordered size="small" :column="1">
    <DescriptionsItem :label="t('page.teacherSites.name')">
      <bdi>{{ activeSite.name }}</bdi>
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.teacherSites.unit')">
      <bdi>{{ activeSite.unit || t('page.common.notProvided') }}</bdi>
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.teacherHomepage.match.siteId')">
      <bdi class="break-all">{{ activeSite.site_id }}</bdi>
    </DescriptionsItem>
    <DescriptionsItem v-if="activeSite.reason" :label="t('page.teacherSites.reason')">
      {{ reasonText(activeSite.reason) }}
    </DescriptionsItem>
    <DescriptionsItem
      v-if="activeSite.discipline"
      :label="t('page.teacherHomepage.match.discipline')"
    >
      <bdi>{{ activeSite.discipline }}</bdi>
    </DescriptionsItem>
    <DescriptionsItem
      v-if="activeSite.biography_excerpt"
      :label="t('page.teacherHomepage.match.biography')"
    >
      <span class="break-words" dir="auto">{{ activeSite.biography_excerpt }}</span>
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.teacherHomepage.match.currentDecision')">
      <Tag>{{ t(`page.teacherHomepage.match.decision.${activeSite.decision?.action ?? 'none'}`) }}</Tag>
    </DescriptionsItem>
    <DescriptionsItem
      v-if="activeSite.decision?.teacher_id"
      :label="t('page.teacherHomepage.match.bindingTarget')"
    >
      <bdi class="break-all">{{ activeSite.decision.teacher_id }}</bdi>
    </DescriptionsItem>
    <DescriptionsItem
      v-if="activeSite.matched_teacher_id"
      :label="t('page.teacherHomepage.match.matchedTeacher')"
    >
      <bdi class="break-all">{{ activeSite.matched_teacher_id }}</bdi>
    </DescriptionsItem>
  </Descriptions>
  <Alert
    v-if="!activeSite.present"
    type="info"
    show-icon
    :message="t('page.teacherHomepage.match.siteMissing')"
  />
  <div>
    <h4 class="m-0 text-sm font-semibold">
      {{ t('page.teacherHomepage.match.teacherCandidates') }}
    </h4>
    <p v-if="activeSite.candidate_count > activeSite.candidates.length" class="my-2 text-sm opacity-70">
      {{ t('page.teacherHomepage.match.candidateLimit', {
        shown: format.number(activeSite.candidates.length),
        total: format.number(activeSite.candidate_count),
      }) }}
    </p>
    <p v-if="activeSite.candidates.length === 0" class="my-2 text-sm opacity-70">
      {{ t('page.common.empty') }}
    </p>
    <ul v-else class="m-0 divide-y p-0">
      <li
        v-for="teacher in activeSite.candidates"
        :key="teacher.teacher_id"
        class="flex flex-wrap items-center justify-between gap-2 py-2"
      >
        <span class="min-w-0 break-words">
          <bdi class="font-medium">{{ teacher.name }}</bdi>
          <bdi v-if="teacher.department || teacher.department_id" class="block text-sm">
            {{ teacher.department || teacher.department_id }}
          </bdi>
          <bdi v-if="teacher.title" class="block text-sm">{{ teacher.title }}</bdi>
          <bdi class="block break-all text-xs opacity-70">{{ teacher.teacher_id }}</bdi>
        </span>
        <Button
          v-if="canWrite"
          :disabled="locked"
          :aria-pressed="selectedTeacher?.teacher_id === teacher.teacher_id"
          @click="emit('select', teacher)"
        >
          {{ t('page.teacherHomepage.match.chooseTeacher') }}
        </Button>
      </li>
    </ul>
  </div>
  <div v-if="canWrite" class="grid gap-2">
    <div v-if="selectedTeacher" class="flex flex-wrap items-center gap-2">
      <p class="m-0">
        {{ t('page.teacherHomepage.match.selectedTeacher') }}
        <bdi class="font-semibold">{{ selectedTeacher.name }}</bdi>
        <bdi class="break-all text-xs opacity-70">{{ selectedTeacher.teacher_id }}</bdi>
      </p>
      <Button :disabled="locked" @click="selectedTeacher = undefined">
        {{ t('page.teacherHomepage.match.clearTeacher') }}
      </Button>
    </div>
    <div class="flex flex-wrap gap-2">
      <Popconfirm
        :title="confirmText('bind')"
        :ok-text="t('page.common.confirm')"
        :cancel-text="t('page.common.cancel')"
        :disabled="locked || !activeSite.present || !selectedTeacher"
        @confirm="emit('decide', 'bind')"
      >
        <Button type="primary" :disabled="locked || !activeSite.present || !selectedTeacher">
          {{ t('page.teacherHomepage.match.action.bind') }}
        </Button>
      </Popconfirm>
      <Popconfirm
        v-if="activeSite.decision?.action !== 'reject' && (activeSite.present || !activeSite.decision)"
        :title="confirmText('reject')"
        :ok-text="t('page.common.confirm')"
        :cancel-text="t('page.common.cancel')"
        :disabled="locked"
        @confirm="emit('decide', 'reject')"
      >
        <Button :disabled="locked">{{ t('page.teacherHomepage.match.action.reject') }}</Button>
      </Popconfirm>
      <Popconfirm
        v-if="activeSite.decision"
        :title="confirmText('revoke')"
        :ok-text="t('page.common.confirm')"
        :cancel-text="t('page.common.cancel')"
        :disabled="locked"
        @confirm="emit('decide', 'revoke')"
      >
        <Button :disabled="locked">{{ t('page.teacherHomepage.match.action.revoke') }}</Button>
      </Popconfirm>
    </div>
  </div>
</template>
