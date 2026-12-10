<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/storage';

import { computed, onMounted, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Space, Tag } from 'ant-design-vue';

import { ApiError } from '#/shared/api/errors';
import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useHttp, useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { storageSchemas } from '#/shared/api/schemas/storage';

type Policy = components['schemas']['RestrictedIntakePolicy'];
type Status = components['schemas']['RestrictedIntakeStatus'];

const url = '/api/v1/storage/restricted-intake-policy';
const statusSchema = parseSchema<Status>(storageSchemas, 'RestrictedIntakeStatus');
const policySchema = parseSchema<Policy>(storageSchemas, 'RestrictedIntakePolicy');
const session = useSession();
const http = useHttp();
const { t } = useI18n();
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "storage", "RestrictedIntakeView", "load"], (signal) => http.json(url, statusSchema, { signal }));
const policy = load.data;
const actor = computed(() => session.session.value?.profile.id);
const owner = ref<string>();
const ownsWrite = computed(() => !!actor.value && owner.value === actor.value);
const write = useMutation({
  onDenied: () => {
    if (ownsWrite.value) void load.reload();
  },
});
const saved = ref(false);
const awaitingReceipt = computed(() => ownsWrite.value && write.uncertain.value);
const locked = computed(() => write.busy.value || write.uncertain.value || load.status.value === 'loading');
const gateMessage = computed(() => {
  if (write.error.value === 'restricted_intake_control_unavailable') return 'restrictedIntake.controlUnavailable';
  if (write.error.value === 'restricted_encryption_unavailable') return 'restrictedIntake.deploymentDisabled';
  return '';
});
const stateKey = computed(() => {
  if (!policy.value?.deployment_enabled) return 'restrictedIntake.deploymentDisabled';
  return policy.value.paused ? 'restrictedIntake.paused' : 'restrictedIntake.active';
});

watch(actor, (current, previous) => {
  if (previous) {
    load.clear();
    saved.value = false;
    write.dismiss();
  }
  if (current) void load.reload();
});
onMounted(() => { void load.reload(); });
useLeaveGuard(() => ownsWrite.value && (write.busy.value || write.uncertain.value) ? t('page.common.leaveUncertain') : '');

function refresh() {
  saved.value = false;
  write.dismiss();
  return load.reload();
}

async function finish(result: unknown) {
  if (!ownsWrite.value) return;
  if (result || gateMessage.value) {
    await load.reload();
    saved.value = !!result && load.status.value === 'ready';
  }
}

async function change() {
  const current = policy.value;
  const subject = actor.value;
  if (!current?.can_manage || !current.control_ready || !subject || locked.value || write.error.value === 'conflict' || (current.paused && !current.deployment_enabled)) return;
  saved.value = false;
  owner.value = subject;
  const body: Policy = { revision: current.revision, paused: !current.paused };
  const result = await write.run(url, body, async (requested, key) => {
    if (actor.value !== subject) throw new ApiError('forbidden');
    try {
      return await http.json(url, policySchema, { method: 'PUT', body: requested, key });
    } catch (error) {
      if (error instanceof ApiError && ['restricted_encryption_unavailable', 'restricted_intake_control_unavailable'].includes(error.code)) {
        throw new ApiError(error.code, false, error.status);
      }
      throw error;
    }
  });
  await finish(result);
}

async function retryOriginal() {
  if (awaitingReceipt.value) await finish(await write.retry());
}
</script>

<template>
  <AdminPage :title="t('restrictedIntake.title')" :description="t('restrictedIntake.description')">
    <div class="max-w-3xl space-y-3">
      <MutationAlert
        v-if="!gateMessage"
        :busy="write.busy.value"
        :error="write.error.value"
        :uncertain="awaitingReceipt"
        :success="saved ? t('restrictedIntake.saved') : undefined"
        @retry="retryOriginal"
      />
      <Alert v-else type="warning" show-icon :message="t(gateMessage)" />
      <LoadState :status="load.status.value" :error="load.error.value" @retry="refresh">
        <Card v-if="policy" size="small">
          <div class="space-y-4">
            <div>
              <Tag :color="policy.deployment_enabled && !policy.paused ? 'green' : 'orange'">{{ t(stateKey) }}</Tag>
            </div>
            <p v-if="!policy.control_ready && !gateMessage" class="text-muted-foreground">{{ t('restrictedIntake.controlUnavailable') }}</p>
            <p v-else-if="!policy.can_manage" class="text-muted-foreground">{{ t('restrictedIntake.readOnly') }}</p>
            <Space wrap>
              <Button
                v-if="policy.can_manage"
                type="primary"
                :loading="write.busy.value"
                :disabled="locked || write.error.value === 'conflict' || !policy.control_ready || (policy.paused && !policy.deployment_enabled)"
                @click="change"
              >
                {{ t(policy.paused ? 'restrictedIntake.resume' : 'restrictedIntake.pause') }}
              </Button>
              <Button :disabled="locked" @click="refresh">{{ t('page.common.refresh') }}</Button>
            </Space>
          </div>
        </Card>
      </LoadState>
    </div>
  </AdminPage>
</template>
