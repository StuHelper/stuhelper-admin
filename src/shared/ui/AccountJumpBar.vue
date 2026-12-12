<script setup lang="ts">
import type { AccountJumpDestination } from '#/shared/account-jump';

import { computed } from 'vue';
import { useRouter } from 'vue-router';

import { useI18n } from 'vue-i18n';

import {
  fromIssuerSubject,
  parseAccountIdentifier,
  useAccountJump,
} from '#/shared/account-jump';
import { useCapabilities } from '#/shared/capabilities';
import { useNavigation } from '#/shared/navigation';

const props = withDefaults(
  defineProps<{
    account?: string;
    directory?: boolean;
    issuer?: string;
    nickname?: string;
    shortId?: string;
    subject?: string;
  }>(),
  {
    account: '',
    directory: false,
    issuer: undefined,
    nickname: undefined,
    shortId: undefined,
    subject: undefined,
  },
);

const { t } = useI18n();
const router = useRouter();
const capabilities = useCapabilities();
const navigation = useNavigation();
const accountJump = useAccountJump();

const target = computed(() =>
  props.issuer !== undefined || props.subject !== undefined
    ? fromIssuerSubject(props.issuer ?? '', props.subject ?? '')
    : parseAccountIdentifier(props.account),
);

const destinations = computed(() => {
  const list: {
    key: AccountJumpDestination;
    label: string;
    path: string;
  }[] = [];
  if (
    capabilities.has('billing.manage') &&
    (target.value.issuer || accountJump.recentIssuer.value || target.value.subject)
  ) {
    list.push({
      key: 'billing',
      label: t('page.accountJump.toBilling'),
      path: '/billing/accounts',
    });
  }
  if (capabilities.has('qq-binding.manage')) {
    list.push({
      key: 'qqBinding',
      label: t('page.accountJump.toQqBinding'),
      path: '/qq-binding',
    });
  }
  list.push(
    {
      key: 'roles',
      label: t('page.accountJump.toRoles'),
      path: '/system/roles',
    },
  );
  if (props.directory) list.push({
    key: 'sessions',
    label: t('page.accountJump.toSessions'),
    path: '/system/sessions',
  });
  return list.filter(item => navigation.canShow(item.path));
});

async function go(destination: AccountJumpDestination, path: string) {
  if (!target.value.subject && !target.value.principalKey) return;
  const cancel = accountJump.prepare(destination, { ...target.value, nickname: props.nickname, shortId: props.shortId });
  const school = router.currentRoute?.value?.query?.school;
  const query = typeof school === 'string' && school ? { school } : undefined;
  try {
    const failure = await router.push(query ? { path, query } : path);
    if (failure || router.currentRoute.value.path !== path) cancel();
  } catch (error) {
    cancel();
    throw error;
  }
}

</script>

<template>
  <span
    v-if="target.principalKey && destinations.length > 0"
    class="inline-flex max-w-full flex-wrap items-center gap-1"
  >
    <button
      v-for="item in destinations"
      :key="item.key"
      type="button"
      class="border-border bg-muted/40 hover:bg-muted text-primary rounded border px-1.5 py-0.5 text-xs whitespace-normal"
      @click="go(item.key, item.path)"
    >
      {{ item.label }}
    </button>
  </span>
</template>
