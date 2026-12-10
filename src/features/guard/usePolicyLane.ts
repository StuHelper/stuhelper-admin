import type { LaneApi, LaneView, PolicyPreview } from './policyApi';

import { computed, ref, shallowRef } from 'vue';

import { useMutation, useScopedQuery } from '#/shared/composables/async';

type Operation = 'preview' | 'publish' | 'rollback' | 'save';
let laneSeq = 0;

export function usePolicyLane<Configuration>(api: LaneApi<Configuration>, afterWrite: () => void) {
  const laneId = ++laneSeq;
  const state = shallowRef<LaneView<Configuration>>();
  const configuration = shallowRef<Configuration>();
  const preview = shallowRef<PolicyPreview>();
  const rollbackTarget = ref<'' | number>('');
  const rollbackOpen = ref(false);
  const lastReceipt = ref<Operation>();
  const load = useScopedQuery(
    (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'guard', 'policy-lane', laneId],
    api.get,
  );
  const write = useMutation({ onDenied: clearDenied });

  const conflict = computed(() => write.error.value === 'conflict');
  const frozen = computed(() => write.busy.value || write.uncertain.value || conflict.value);
  const dirty = computed(() => {
    const baseline = state.value?.draft?.configuration ?? state.value?.active.configuration;
    return baseline !== undefined && JSON.stringify(baseline) !== JSON.stringify(configuration.value);
  });
  const unsaved = computed(() => dirty.value);
  const canPreview = computed(() => !!state.value?.draft && !dirty.value && !frozen.value);
  const canPublish = computed(() => canPreview.value && preview.value?.draft_revision === state.value?.draft?.revision
    && preview.value?.base_revision === state.value?.active.revision);
  const canRollback = computed(() => {
    const target = rollbackTarget.value;
    const active = state.value?.active.revision;
    return !!active && typeof target === 'number' && Number.isSafeInteger(target) && target >= 1 && target < active
      && !frozen.value && !dirty.value;
  });

  function clearDenied() {
    state.value = undefined;
    configuration.value = undefined;
    preview.value = undefined;
    rollbackTarget.value = '';
    rollbackOpen.value = false;
    lastReceipt.value = undefined;
    load.clear();
  }

  function adopt(next: LaneView<Configuration>) {
    state.value = next;
    configuration.value = next.draft?.configuration ?? next.active.configuration;
    preview.value = undefined;
    rollbackTarget.value = '';
    rollbackOpen.value = false;
  }

  async function reload() {
    if (write.busy.value || write.uncertain.value) return;
    clearDenied();
    write.dismiss();
    await load.reload();
    if (load.data.value) adopt(load.data.value);
  }

  function edit(next: Configuration) {
    configuration.value = next;
    preview.value = undefined;
    lastReceipt.value = undefined;
  }

  async function submit<Body, Receipt>(
    action: Operation,
    body: Body,
    send: (payload: Body, key: string) => Promise<Receipt>,
    apply: (receipt: Receipt) => void,
  ) {
    lastReceipt.value = undefined;
    const complete = await write.run(action, body, async (payload, key) => {
      const receipt = await send(payload, key);
      return () => {
        apply(receipt);
        lastReceipt.value = action;
        afterWrite();
      };
    });
    complete?.();
  }

  async function retry() {
    const complete = await write.retry();
    if (typeof complete === 'function') complete();
  }

  function save() {
    const value = configuration.value;
    const current = state.value;
    if (!current || value === undefined || !dirty.value || frozen.value) return;
    return submit('save', {
      expected_revision: current.active.revision,
      expected_draft_revision: current.draft?.revision ?? 0,
      configuration: value,
    }, api.save, adopt);
  }

  function runPreview() {
    const draft = state.value?.draft;
    if (!draft || !canPreview.value) return;
    preview.value = undefined;
    return submit('preview', { draft_revision: draft.revision }, api.preview, (result) => { preview.value = result; });
  }

  function publish() {
    const ready = preview.value;
    if (!ready || !canPublish.value) return;
    return submit('publish', { draft_revision: ready.draft_revision, preview_id: ready.id }, api.publish, adopt);
  }

  function rollback() {
    const revision = state.value?.active.revision;
    const target = rollbackTarget.value;
    if (revision === undefined || typeof target !== 'number' || !canRollback.value) return;
    return submit('rollback', { expected_revision: revision, target_revision: target }, api.rollback, adopt);
  }

  return {
    state, configuration, load, write, conflict, frozen, dirty, unsaved, preview, lastReceipt,
    rollbackTarget, rollbackOpen, canPreview, canPublish, canRollback,
    reload, edit, retry, save, runPreview, publish, rollback,
  };
}
