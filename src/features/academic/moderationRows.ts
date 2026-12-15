import { computed, reactive, watch, type Ref } from 'vue';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { useDateTimeInput } from '#/shared/date-time-input';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { type AdminEntry, type Task, useAcademicAdmin, pageSize } from './api';
import { communityKinds } from './communityKinds';

export function useModerationRows(props: { mode: 'queue' | 'content' }, school: Ref<string>, onDenied: () => void) {
  const api = useAcademicAdmin();
  const { invalid, toInstant } = useDateTimeInput();
  const stateQuery = useOptionalRouteQuery('state', props.mode === 'queue' ? 'waiting' : '', 'replace');
  const kindQuery = useOptionalRouteQuery('type', '', 'replace');
  const taskKindQuery = useOptionalRouteQuery('task_kind', '', 'replace');
  const categoryQuery = useOptionalRouteQuery('category', '', 'replace');
  const fromQuery = useOptionalRouteQuery('from', '', 'replace');
  const untilQuery = useOptionalRouteQuery('until', '', 'replace');
  function parseQueueStateQuery(value: string): string {
    if (value === 'all') return '';
    return value || 'waiting';
  }
  const filters = reactive({
    state: props.mode === 'queue' ? parseQueueStateQuery(stateQuery.value) : stateQuery.value || '',
    kind: kindQuery.value || '',
    taskKind: taskKindQuery.value || '',
    category: categoryQuery.value || '',
    range: (fromQuery.value && untilQuery.value
      ? [fromQuery.value, untilQuery.value]
      : undefined) as [string, string] | undefined,
  });
  let syncingFromUrl = false;
  watch(
    () => [filters.state, filters.kind, filters.taskKind, filters.category, filters.range?.[0] ?? '', filters.range?.[1] ?? ''] as const,
    ([st, kd, tk, cat, fr, un]) => {
      if (props.mode !== 'queue' || syncingFromUrl) return;
      stateQuery.value = st === '' ? 'all' : st;
      kindQuery.value = kd;
      taskKindQuery.value = tk;
      categoryQuery.value = cat;
      fromQuery.value = fr;
      untilQuery.value = un;
    },
  );
  watch(
    [stateQuery, kindQuery, taskKindQuery, categoryQuery, fromQuery, untilQuery],
    ([st, kd, tk, cat, fr, un]) => {
      if (props.mode !== 'queue') return;
      const nextState = parseQueueStateQuery(st);
      const nextRange: [string, string] | undefined = fr && un ? [fr, un] : undefined;
      const changed =
        filters.state !== nextState ||
        filters.kind !== kd ||
        filters.taskKind !== tk ||
        filters.category !== cat ||
        (filters.range?.[0] ?? '') !== (nextRange?.[0] ?? '') ||
        (filters.range?.[1] ?? '') !== (nextRange?.[1] ?? '');
      if (!changed) return;
      syncingFromUrl = true;
      filters.state = nextState;
      filters.kind = kd;
      filters.taskKind = tk;
      filters.category = cat;
      filters.range = nextRange;
      syncingFromUrl = false;
      if (school.value && !invalidRange.value) void rows.reload();
    },
  );
  const invalidRange = computed(() => invalid(...(filters.range ?? [])));
  const maxSkippedEmptyPages = 5;
  function selectedFilters() {
    const [from, until] = filters.range?.map(value => toInstant(value)) ?? [];
    return { ...filters, from, until };
  }
  let appliedFilters = selectedFilters();

  const rows = useScopedInfiniteQuery<AdminEntry | Task>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationView", props.mode, "rows"], async (after, signal) => {
    if (!school.value) return { items: [], next: '' };
    // Keep the submitted filters paired with their pagination cursor.
    if (!after) appliedFilters = selectedFilters();
    if (props.mode === 'queue') {
      const { from, until } = appliedFilters;
      const query = {
        school_id: school.value,
        state: appliedFilters.state,
        kind: appliedFilters.taskKind,
        category: appliedFilters.category,
        content_kind: appliedFilters.kind,
        from,
        until,
        after,
        limit: pageSize,
      };
      if (query.content_kind === 'community') {
        // The API accepts one kind per request. Keep a cursor only for each unfinished kind.
        const cursors = new URLSearchParams(after);
        const kinds = communityKinds.filter((kind) => !after || cursors.has(kind));
        const pages = await Promise.all(kinds.map(async (kind) => {
          const page = await api.taskPage({
            ...query, content_kind: kind, after: cursors.get(kind) ?? '',
          }, signal);
          return { kind, page };
        }));
        const next = new URLSearchParams();
        for (const { kind, page } of pages) {
          if (page.next_cursor) next.set(kind, page.next_cursor);
        }
        return { items: pages.flatMap(({ page }) => page.items), next: next.toString() };
      }
      if (query.content_kind === 'teacher_homepage') {
        const page = await api.taskPage(query, signal);
        return { items: page.items, next: page.next_cursor };
      }
      let cursor = after;
      for (let step = 0; step < maxSkippedEmptyPages; step++) {
        const page = await api.taskPage(
          { ...query, after: cursor, include_teacher_homepage: true },
          signal,
        );
        const next = page.next_cursor;
        // Resource reviews have their own queue.
        const visible = page.items.filter((task) => task.content_kind !== 'resource');
        if (visible.length > 0 || !next || next === cursor) {
          return { items: visible, next };
        }
        cursor = next;
      }
      return { items: [], next: cursor };
    }
    const page = await api.entries(
      {
        school_id: school.value,
        kind: appliedFilters.kind,
        state: appliedFilters.state,
        after,
        limit: pageSize,
      },
      signal,
    );
    return { items: page.items, next: page.next };
  }, {
    onDenied,
  });
  const tasks = computed(() =>
    rows.items.value.filter((row): row is Task => 'submission' in row),
  );
  const entries = computed(() =>
    rows.items.value.filter((row): row is AdminEntry => 'input' in row),
  );
  return { rows, tasks, entries, filters, invalidRange };
}
