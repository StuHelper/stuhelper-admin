<script setup lang="ts">
import type { UserMatch } from './api';

import { computed, inject, ref, useId, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Input, Tag } from 'ant-design-vue';

import { useScopedQuery } from '#/shared/composables/async';
import { sessionKey } from '#/shared/session';
import AccountJumpBar from '#/shared/ui/AccountJumpBar.vue';
import LoadState from '#/shared/ui/LoadState.vue';

import { useInformationQuery } from './api';
const _instanceId = useId();

const props = defineProps<{ disabled?: boolean; inputId?: string; label?: string; selector?: boolean }>();
const selected = defineModel<UserMatch>();
const id = useId();
const { t, te } = useI18n();
const api = useInformationQuery();
const session = inject(sessionKey, undefined);
let route: ReturnType<typeof useRoute> | undefined;
try {
  route = useRoute();
} catch {
  route = undefined;
}
function readRouteQ(): string {
  if (props.selector) return '';
  if (route) {
    const raw = route.query.q;
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0];
    return '';
  }
  return typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('q') ?? ''
    : '';
}
const input = ref(readRouteQ());
const ready = computed(() => !props.disabled && Boolean(input.value.trim()));
const result = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "information-query", "UserSearch", "result", _instanceId], signal => api.searchUsers(
  props.selector ? { query: input.value.trim(), mode: 'selector' } : { query: input.value.trim() },
  signal,
), { onDenied: () => { selected.value = undefined; } });
const contacts = ['qq', 'phone', 'email'] as const;

watch(input, result.clear, { flush: 'sync' });
if (route && !props.selector) {
  watch(
    () => route.query.q,
    () => {
      const next = readRouteQ();
      if (next !== input.value) {
        input.value = next;
        if (next.trim() && !props.disabled) void result.reload();
      }
    },
  );
}
watch(() => session?.session.value?.profile.id, (profile, previous) => {
  if (!previous || profile === previous) return;
  selected.value = undefined;
  input.value = '';
  result.clear();
}, { flush: 'sync' });

function search() {
  if (ready.value) void result.reload();
}

function select(user: UserMatch) {
  selected.value = user;
  input.value = '';
  result.clear();
}

function state(value: string) {
  const key = `page.userSearch.verificationState.${value}`;
  return te(key) ? t(key) : t('page.common.notProvided');
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3">
    <div v-if="selector && selected" class="flex min-w-0 flex-wrap items-center gap-2">
      <strong class="break-words">{{ selected.nickname || selected.short_id || t('page.userSearch.selected') }}</strong>
      <bdi v-if="selected.nickname && selected.short_id" class="text-muted-foreground break-all text-sm">{{ selected.short_id }}</bdi>
      <span v-if="selected.school" class="text-muted-foreground break-words text-sm">{{ selected.school }}</span>
      <Button size="small" :disabled="disabled" @click="selected = undefined">{{ t('page.userSearch.change') }}</Button>
    </div>
    <template v-else>
      <label v-if="!label" :for="inputId || id" class="font-medium">{{ t('page.userSearch.query') }}</label>
      <div class="flex flex-wrap gap-2">
        <Input
          :id="inputId || id"
          v-model:value="input"
          type="search"
          autocomplete="off"
          :maxlength="256"
          :aria-label="label || t('page.userSearch.query')"
          :placeholder="t('page.userSearch.placeholder')"
          :disabled="disabled"
          class="min-w-40 flex-1"
          @keydown.enter.prevent.stop="search"
        />
        <Button type="primary" :disabled="!ready" :loading="result.status.value === 'loading'" @click="search">{{ t('page.userSearch.submit') }}</Button>
      </div>
      <LoadState
        v-if="result.status.value !== 'idle'"
        :status="result.status.value"
        :error="result.error.value"
        :empty="result.data.value?.items.length === 0"
        :empty-text="t('page.lookup.empty')"
        @retry="search"
      >
        <ul class="grid min-w-0 gap-2" :aria-label="t('page.lookup.results')">
          <li v-for="user in result.data.value?.items" :key="user.account" class="border-border min-w-0 rounded-md border p-3">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <strong class="break-words">{{ user.nickname || user.short_id || t('page.userSearch.selected') }}</strong>
              <bdi v-if="user.nickname && user.short_id" class="text-muted-foreground break-all text-sm">{{ user.short_id }}</bdi>
              <span v-if="user.school" class="text-muted-foreground break-words text-sm">{{ user.school }}</span>
              <Button v-if="selector" type="link" size="small" :disabled="disabled" @click="select(user)">{{ t('page.userSearch.select') }}</Button>
            </div>
            <template v-if="!selector">
              <dl class="mt-2 grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-center gap-x-3 gap-y-1 text-sm">
                <dt class="text-muted-foreground">{{ t('page.userSearch.verification') }}</dt>
                <dd class="m-0"><Tag>{{ state(user.verification_status || '') }}</Tag></dd>
                <template v-for="contact in contacts" :key="contact">
                  <dt class="text-muted-foreground">{{ t(`page.userSearch.${contact}`) }}</dt>
                  <dd class="m-0 break-all">
                    <bdi v-if="user[contact]">{{ user[contact] }}</bdi>
                    <span v-else-if="user[`${contact}_bound`] !== undefined">{{ t(user[`${contact}_bound`] ? 'page.userSearch.bound' : 'page.userSearch.unbound') }}</span>
                    <span v-else>{{ t('page.common.notProvided') }}</span>
                  </dd>
                </template>
              </dl>
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <RouterLink
                  :to="
                    route?.query.school && typeof route.query.school === 'string'
                      ? { path: `/users/${encodeURIComponent(user.account)}`, query: { school: route.query.school } }
                      : `/users/${encodeURIComponent(user.account)}`
                  "
                >
                  <Button size="small" type="primary" ghost>{{ t('userOverview.open360') }}</Button>
                </RouterLink>
                <AccountJumpBar directory :account="user.account" :nickname="user.nickname" :short-id="user.short_id" />
              </div>
            </template>
          </li>
        </ul>
        <Alert v-if="result.data.value?.has_more" class="mt-2" type="info" show-icon :message="t('page.userSearch.more')" />
      </LoadState>
    </template>
  </div>
</template>
