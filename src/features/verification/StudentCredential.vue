<script setup lang="ts">
import { Button, Card, Descriptions, DescriptionsItem, Space, Tag } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '#/shared/format';
import { stateColor } from '#/shared/ui/state-color';
import { schoolDataSchoolId, type Credential, type StudentProfile } from './api';
import SchoolDataAuthorization from './SchoolDataAuthorization.vue';

defineProps<{ credential: Credential; studentProfile?: StudentProfile; locked: boolean }>();
const emit = defineEmits<{
  profile: [mode: 'basic' | 'document' | 'full' | 'raw'];
  manage: [kind: 'graduate' | 'revoke'];
  recheck: [];
}>();
const { t, te } = useI18n();
const format = useFormat();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
function profileValue(value: unknown, field: string) {
  if (value === null || value === undefined || value === '')
    return t('page.common.notProvided');
  if (
    field === 'identity_valid_until' &&
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  ) {
    return format.value.dateTime(value);
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}
</script>

<template>
  <Descriptions
    :column="{ xs: 1, sm: 2 }"
    size="small"
    bordered
    class="mb-4"
  >
    <DescriptionsItem :label="t('page.verification.student')">
      {{ credential.student_display }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.common.status')">
      <Tag :color="stateColor(credential.state)">{{ label(`page.verification.states.${credential.state}`) }}</Tag>
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.verification.study')">
      {{ label(`page.verification.stages.${credential.stage}`) }} ·
      {{ label(`page.verification.kinds.${credential.kind}`) }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.verification.method')">
      {{ label(`page.verification.methods.${credential.method}`) }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.verification.verifiedAt')">
      {{ format.dateTime(credential.verified_at) }}
    </DescriptionsItem>
    <DescriptionsItem :label="t('page.verification.expiresAt')">
      {{
        credential.expires_at
          ? format.dateTime(credential.expires_at)
          : t('page.verification.permanent')
      }}
    </DescriptionsItem>
  </Descriptions>
  <Space class="mb-4" wrap>
    <Button :disabled="locked" @click="emit('profile', 'basic')">
      {{ t('page.verification.profileBasic') }}
    </Button>
    <Button :disabled="locked" @click="emit('profile', 'full')">
      {{ t('page.verification.profileFull') }}
    </Button>
    <Button :disabled="locked" @click="emit('profile', 'document')">
      {{ t('page.verification.profileDocument') }}
    </Button>
    <Button :disabled="locked" @click="emit('profile', 'raw')">
      {{ t('page.verification.profileRaw') }}
    </Button>
  </Space>
  <Card
    v-if="studentProfile"
    size="small"
    class="mb-4"
    :title="t('page.verification.profileTitle')"
  >
    <p class="text-muted-foreground mb-2 text-sm">
      {{
        label(
          `page.verification.profileStatus.${studentProfile.data_status}`,
        )
      }}
      <template v-if="studentProfile.collected_at">
        · {{ format.dateTime(studentProfile.collected_at) }}
      </template>
    </p>
    <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
      <DescriptionsItem
        v-for="(value, field) in studentProfile.fields"
        :key="field"
        :label="label(`page.verification.profileFields.${String(field)}`)"
      >
        {{ profileValue(value, String(field)) }}
        <span
          v-if="studentProfile.field_sources[field]"
          class="text-muted-foreground ms-1 text-xs"
        >
          ·
          {{
            label(
              `page.verification.profileSources.${studentProfile.field_sources[field] ?? ''}`,
            )
          }}
        </span>
      </DescriptionsItem>
    </Descriptions>
    <pre
      v-if="studentProfile.raw_data"
      class="bg-muted mt-3 max-h-80 overflow-auto rounded p-3 text-xs"
    >{{ studentProfile.raw_data }}</pre>
  </Card>
  <SchoolDataAuthorization
    v-if="credential.school_id === schoolDataSchoolId"
    :credential-id="credential.id"
  />
  <Space wrap>
    <Button
      v-if="credential.school_id === schoolDataSchoolId"
      :disabled="locked || credential.state !== 'active'"
      @click="emit('recheck')"
    >
      {{ t('page.verification.schoolData.recheckOne') }}
    </Button>
    <Button
      :disabled="locked || credential.state !== 'active'"
      @click="emit('manage', 'graduate')"
    >
      {{ t('page.verification.graduate') }}
    </Button>
    <Button
      danger
      :disabled="
        locked || credential.state !== 'active'
      "
      @click="emit('manage', 'revoke')"
    >
      {{ t('page.verification.revoke') }}
    </Button>
  </Space>
</template>
