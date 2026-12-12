<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import { Button, Checkbox, CheckboxGroup, DatePicker, Form, FormItem, Input, Space, Switch } from 'ant-design-vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '#/shared/format';
import { methods, schoolDataSchoolId, type School } from './api';
import CancelPendingRechecks from './CancelPendingRechecks.vue';

const props = defineProps<{ school: School; locked: boolean; saving: boolean; canCancelPending: boolean }>();
const emit = defineEmits<{ save: [school: School]; recheck: []; cancel: [] }>();
// The parent keys the editor by school and revision. Never edit the cached read.
const config = ref({
  ...props.school,
  methods: [...props.school.methods],
  school_data_recheck_days: props.school.school_data_recheck_days ?? 0,
});
const materialTypes = ref(props.school.material_types.join(', '));
const teacherMaterials = ref((props.school.teacher_material_types ?? []).join(', '));
function materialList(value: string) {
  return value.split(',').map(item => item.trim()).filter(Boolean);
}
const validDays = computed(() => {
  const { newcomer_days: newcomer, school_data_recheck_days: recheck } = config.value;
  return Number.isSafeInteger(newcomer) && newcomer >= 0 && newcomer <= 366 &&
    Number.isSafeInteger(recheck) && recheck >= 0 && recheck <= 365;
});
function save() {
  if (props.locked || !config.value.id || !validDays.value) return;
  emit('save', {
    ...config.value,
    methods: [...config.value.methods],
    teacher_enabled: config.value.teacher_enabled === true,
    teacher_material_types: materialList(teacherMaterials.value),
    material_types: materialList(materialTypes.value),
  });
}
const format = useFormat();
const { t, te } = useI18n();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
</script>

<template>
  <Form layout="vertical" class="max-w-3xl" @submit.prevent="save">
    <div class="grid gap-4 md:grid-cols-2">
      <FormItem
        :label="t('page.verification.schoolName')"
        html-for="verificationview-field-5"
      >
        <Input
          id="verificationview-field-5"
          v-model:value="config.name"
          :maxlength="100"
          :disabled="locked"
        />
      </FormItem>
      <FormItem
        :label="t('page.verification.enabled')"
        html-for="verificationview-field-6"
      >
        <Switch
          id="verificationview-field-6"
          v-model:checked="config.enabled"
          :disabled="locked"
        />
      </FormItem>
      <FormItem
        :label="t('page.verification.noticeVersion')"
        html-for="verificationview-field-7"
      >
        <Input
          id="verificationview-field-7"
          v-model:value="config.notice_version"
          :maxlength="64"
          :disabled="locked"
        />
      </FormItem>
      <FormItem
        :label="t('page.verification.openingDate')"
        :extra="t('page.verification.openingDateHint')"
        html-for="verificationview-field-8"
      >
        <DatePicker
          id="verificationview-field-8"
          v-model:value="config.opening_date"
          value-format="YYYY-MM-DD"
          :disabled="locked"
        />
      </FormItem>
      <FormItem
        :label="t('page.verification.newcomerDays')"
        html-for="verificationview-field-9"
      >
        <NumericDraft :before="school.newcomer_days"
          id="verificationview-field-9"
          v-model:value="config.newcomer_days"
          :minimum="0"
          :maximum="366"
          :disabled="locked"
        />
      </FormItem>
      <FormItem
        :label="t('page.verification.emailDomain')"
        html-for="verificationview-field-10"
      >
        <Input
          id="verificationview-field-10"
          v-model:value="config.email_domain"
          :maxlength="253"
          :disabled="locked"
        />
      </FormItem>
      <FormItem
        v-if="config.id === schoolDataSchoolId"
        :label="t('page.verification.schoolData.recheckDays')"
        :extra="t('page.verification.schoolData.recheckDaysHint')"
        html-for="verificationview-field-school-data"
      >
        <Space wrap>
          <NumericDraft :before="school.school_data_recheck_days ?? 0"
            id="verificationview-field-school-data"
            v-model:value="config.school_data_recheck_days"
            :minimum="0"
            :maximum="365"
            :disabled="locked"
          />
          <Button :disabled="locked" @click="emit('recheck')">
            {{ t('page.verification.schoolData.recheckAll') }}
          </Button>
        </Space>
      </FormItem>
      <CancelPendingRechecks
        v-if="canCancelPending"
        :disabled="locked"
        @confirm="emit('cancel')"
      />
    </div>
    <FormItem :label="t('page.verification.methodsLabel')">
      <CheckboxGroup v-model:value="config.methods" :disabled="locked">
        <Checkbox
          v-for="method in methods"
          :key="method"
          :value="method"
        >
          {{ label(`page.verification.methods.${method}`) }}
        </Checkbox>
      </CheckboxGroup>
    </FormItem>
    <FormItem :label="t('page.verification.teacherEnabled')">
      <Switch v-model:checked="config.teacher_enabled" :disabled="locked" :aria-label="t('page.verification.teacherEnabled')" />
    </FormItem>
    <FormItem :label="t('page.verification.teacherMaterials')" html-for="teacher-material-types">
      <Input id="teacher-material-types" v-model:value="teacherMaterials" :disabled="locked" />
    </FormItem>
    <FormItem
      :label="t('page.verification.materialTypesLabel')"
      :extra="t('page.verification.materialTypesHint')"
      html-for="verificationview-field-11"
    >
      <Input
        id="verificationview-field-11"
        v-model:value="materialTypes"
        :disabled="locked"
      />
    </FormItem>
    <p class="text-muted-foreground mb-3 text-sm">
      {{
        t('page.common.revisionValue', {
          value: format.number(config.revision),
        })
      }}
    </p>
    <p v-if="!validDays" role="alert" class="text-destructive mb-3">
      {{ t('page.verification.dayBounds') }}
    </p>
    <Button
      type="primary"
      html-type="submit"
      :loading="saving"
      :disabled="locked || !config.id || !validDays"
    >
      {{ t('page.common.save') }}
    </Button>
  </Form>
</template>
