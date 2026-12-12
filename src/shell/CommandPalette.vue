<script setup lang="ts">
import type { UserMatch } from '#/features/information-query/api';
import type { MenuRecord } from '#/menus';

import { useEventListener } from '@vueuse/core';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { Input, Modal, Spin, Tag } from 'ant-design-vue';
import { ArrowRight, Search, UserSearch } from 'lucide-vue-next';

import { useInformationQuery } from '#/features/information-query/api';
import { parseAccountIdentifier } from '#/shared/account-jump';
import { useCapabilities } from '#/shared/capabilities';
import { useSchoolScope } from '#/shared/school-scope';
import { useSession } from '#/shared/session';
import { useShellState } from '#/shared/shell-state';

const { t } = useI18n();
const router = useRouter();
const capabilities = useCapabilities();
const session = useSession();
const infoQuery = useInformationQuery();
const { schoolId } = useSchoolScope();
const { accessMenus, commandPaletteOpen, pendingLookup } = useShellState();

const query = ref('');
const activeIndex = ref(0);
const searchInput = ref<HTMLInputElement | null>(null);
const userMatches = ref<UserMatch[]>([]);
const searchingUsers = ref(false);
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchController: AbortController | undefined;

function isCanonicalPrincipalKey(value: string): boolean {
  const parsed = parseAccountIdentifier(value);
  return Boolean(parsed.issuer && parsed.subject && parsed.principalKey === value);
}

interface CommandEntry {
  key: string;
  label: string;
  group: string;
  to: { path: string; query?: Record<string, string> };
  kind: 'route' | 'user' | 'lookup';
}

function withSchool(path: string, extraQuery: Record<string, string> = {}) {
  const nextQuery: Record<string, string> = { ...extraQuery };
  if (schoolId.value) nextQuery.school = schoolId.value;
  return Object.keys(nextQuery).length > 0 ? { path, query: nextQuery } : { path };
}

function flattenMenus(items: MenuRecord[], group = ''): CommandEntry[] {
  const result: CommandEntry[] = [];
  for (const item of items) {
    if (item.children?.length) {
      result.push(...flattenMenus(item.children, t(item.name)));
    } else {
      result.push({
        key: item.path,
        label: t(item.name),
        group: group || t('page.menu.overview'),
        to: withSchool(item.path),
        kind: 'route',
      });
    }
  }
  return result;
}

function cancelUserSearch() {
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = undefined;
  }
  searchController?.abort();
  searchController = undefined;
  searchingUsers.value = false;
}

onBeforeUnmount(cancelUserSearch);

const currentPrincipal = computed(() =>
  session.state.value === 'member' ? (session.session.value?.profile.id ?? '') : '',
);

watch(
  [query, commandPaletteOpen, currentPrincipal],
  ([rawQuery, open, principal]) => {
    cancelUserSearch();
    // Immediately drop stale candidates on query/visibility/session change before waiting on debounce/fetch.
    userMatches.value = [];
    const q = rawQuery.trim();
    if (!open || q.length < 2 || !principal || !capabilities.has('information-query.query')) {
      return;
    }
    searchingUsers.value = true;
    searchTimer = setTimeout(async () => {
      const controller = new AbortController();
      searchController = controller;
      try {
        const result = await infoQuery.searchUsers({ query: q, mode: 'selector' }, controller.signal);
        if (searchController === controller && currentPrincipal.value === principal) {
          userMatches.value = result.items.slice(0, 6);
        }
      } catch {
        if (searchController === controller) {
          userMatches.value = [];
        }
      } finally {
        if (searchController === controller) {
          searchingUsers.value = false;
        }
      }
    }, 180);
  },
);

const entries = computed<CommandEntry[]>(() => {
  const q = query.value.trim();
  const lower = q.toLowerCase();
  const routes = flattenMenus(accessMenus.value).filter((entry) => {
    if (!lower) return true;
    return (
      entry.label.toLowerCase().includes(lower) ||
      entry.group.toLowerCase().includes(lower) ||
      entry.to.path.toLowerCase().includes(lower)
    );
  });

  if (!q) return routes.slice(0, 12);

  const actions: CommandEntry[] = [];
  if (isCanonicalPrincipalKey(q) && !userMatches.value.some((u) => u.account === q)) {
    actions.push({
      key: `principal:${q}`,
      label: t('shell.command.openUser', { target: q }),
      group: t('userOverview.title'),
      to: withSchool(`/users/${encodeURIComponent(q)}`),
      kind: 'user',
    });
  }

  if (capabilities.has('information-query.query')) {
    actions.push({
      key: `lookup:${q}`,
      label: t('shell.command.lookupUser', { target: q }),
      group: t('page.menu.lookup'),
      to: withSchool('/system/lookup'),
      kind: 'lookup',
    });
  }

  // Keep the direct actions in place as asynchronous search results arrive.
  for (const user of userMatches.value) {
    const labelParts = [user.nickname || user.short_id || t('page.userSearch.selected')];
    if (user.nickname && user.short_id) labelParts.push(user.short_id);
    if (user.school) labelParts.push(user.school);
    const match: CommandEntry = {
      key: `match:${user.account}`,
      label: labelParts.join(' · '),
      group: t('userOverview.title'),
      to: withSchool(`/users/${encodeURIComponent(user.account)}`),
      kind: 'user',
    };
    if (user.account === q && isCanonicalPrincipalKey(q)) actions.unshift(match);
    else actions.push(match);
  }

  return [...actions, ...routes].slice(0, 14);
});

watch(entries, () => {
  activeIndex.value = 0;
});

watch(commandPaletteOpen, async (open) => {
  if (!open) {
    cancelUserSearch();
    query.value = '';
    userMatches.value = [];
    activeIndex.value = 0;
    return;
  }
  await nextTick();
  searchInput.value?.focus();
});

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    commandPaletteOpen.value = !commandPaletteOpen.value;
    return;
  }
  if (!commandPaletteOpen.value) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (entries.value.length > 0) {
      activeIndex.value = (activeIndex.value + 1) % entries.value.length;
      void nextTick(() => {
        document.getElementById(`admin-cmd-${activeIndex.value}`)?.scrollIntoView({ block: 'nearest' });
      });
    }
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (entries.value.length > 0) {
      activeIndex.value = (activeIndex.value - 1 + entries.value.length) % entries.value.length;
      void nextTick(() => {
        document.getElementById(`admin-cmd-${activeIndex.value}`)?.scrollIntoView({ block: 'nearest' });
      });
    }
  } else if (event.key === 'Enter') {
    if (event.isComposing || event.keyCode === 229) return;
    const selected = entries.value[activeIndex.value];
    if (selected) {
      event.preventDefault();
      navigate(selected);
    }
  }
});

async function navigate(entry: CommandEntry) {
  const term = entry.kind === 'lookup' ? query.value.trim() : '';
  const actor = currentPrincipal.value;
  commandPaletteOpen.value = false;
  await router.push(entry.to);
  if (term && actor && actor === currentPrincipal.value && router.currentRoute.value.path === entry.to.path) {
    pendingLookup.value = term;
  }
}
watch(currentPrincipal, () => { pendingLookup.value = ''; });
</script>

<template>
  <Modal
    v-model:open="commandPaletteOpen"
    :footer="null"
    :closable="true"
    :width="560"
    :title="t('shell.command.title')"
  >
    <div class="flex flex-col gap-3" data-testid="command-palette-modal">
      <Input
        ref="searchInput"
        v-model:value="query"
        :placeholder="t('shell.command.placeholder')"
        :aria-label="t('shell.command.placeholder')"
        allow-clear
        size="large"
      >
        <template #prefix>
          <Search class="size-4 text-muted-foreground" aria-hidden="true" />
        </template>
        <template v-if="searchingUsers" #suffix>
          <Spin size="small" />
        </template>
      </Input>

      <div
        v-if="entries.length === 0"
        class="py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('shell.command.empty') }}
      </div>

      <ul v-else class="m-0 flex max-h-80 list-none flex-col gap-1 overflow-y-auto p-0" role="listbox">
        <li v-for="(entry, index) in entries" :key="entry.key" role="none">
          <button
            :id="`admin-cmd-${index}`"
            type="button"
            role="option"
            :aria-selected="index === activeIndex"
            class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 px-3 py-2 text-start text-sm transition-colors"
            :class="index === activeIndex ? 'bg-accent text-foreground font-medium' : 'bg-transparent text-foreground hover:bg-muted'"
            @click="navigate(entry)"
            @mouseenter="activeIndex = index"
          >
            <span class="flex min-w-0 items-center gap-2">
              <UserSearch v-if="entry.kind !== 'route'" class="size-4 shrink-0 text-primary" aria-hidden="true" />
              <ArrowRight v-else class="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
              <span class="truncate">{{ entry.label }}</span>
            </span>
            <Tag class="!m-0 shrink-0">{{ entry.group }}</Tag>
          </button>
        </li>
      </ul>
    </div>
  </Modal>
</template>
