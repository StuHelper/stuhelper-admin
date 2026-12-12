import { nextTick } from 'vue';
import StorageView from '#/features/storage/StorageView.vue';
import storage from '../../../tests/fixtures/storage-operations.example.json';
import { expect, it, vi } from 'vitest';
import { checkNumber, fillNumber, mountForm } from '../../../tests/support/form-page';
import OpsAlertPolicyCard from '#/features/access/OpsAlertPolicyCard.vue';
import PurposePolicyCard from '#/features/media/PurposePolicyCard.vue';
import QuotaSettingsView from '#/features/media/QuotaSettingsView.vue';
import PolicyView from '#/features/resources/PolicyView.vue';
import SessionSettingsView from '#/features/sessions/SessionSettingsView.vue';
import TransferPolicyCard from '#/features/storage/TransferPolicyCard.vue';

const MiB = 2 ** 20;
const avatar = {
  purpose: 'profile_avatar', module: 'profiles',
  policy: { revision: 1, allowed_types: ['image/jpeg'], max_size: 4 * MiB },
  limits: { allowed_types: ['image/jpeg'], max_size: 8 * MiB },
};
const examples = [
  {
    page: 'SessionSettingsView', component: SessionSettingsView,
    data: { interval_minutes: 30, grace_minutes: 30, version: 1 },
    fields: [['session-review', 240, [4, 5.5, 241]], ['session-grace', 0, [-1, 0.5, 241]]],
  },
  {
    page: 'OpsAlertPolicyCard', component: OpsAlertPolicyCard,
    data: { policy: { revision: 1, cooldown_seconds: 120 }, executors: [] },
    fields: [['ops-alert-cooldown', 86400, [59, 60.5, 86401]]],
  },
  {
    page: 'TransferPolicyCard', component: TransferPolicyCard,
    data: {
      limits: { account_transfers: 8, account_bytes_per_second: 64 * MiB, minimum_bytes_per_second_per_slot: 2 * MiB },
      policy: { revision: 1, account_transfers: 4, account_bytes_per_second: 32 * MiB },
    },
    fields: [['storage-transfer-slots', 8, [0, 1.5, 9]], ['storage-transfer-rate', 8.5, [7, 8.1, 65]]],
  },
  {
    page: 'QuotaSettingsView', component: QuotaSettingsView,
    data: {
      policy: { revision: 1, max_open_uploads: 10, max_files_per_owner: 100, max_versions: 10, max_archive_files: 15, max_archive_bytes: 120 * MiB },
      limits: { max_open_uploads: 20, max_files_per_owner: 500, max_versions: 30, max_archive_files: 100, max_archive_bytes: 1024 * MiB },
    },
    fields: [
      ['media-quota-max_open_uploads', 20, [0, 1.5, 21]], ['media-quota-max_files_per_owner', 500, [0, 1.5, 501]],
      ['media-quota-max_versions', 30, [0, 1.5, 31]], ['media-quota-max_archive_files', 100, [0, 1.5, 101]],
      ['media-quota-max_archive_bytes', 1024, [0, 1.1, 1025]],
    ],
  },
  {
    page: 'PurposePolicyCard', component: PurposePolicyCard, data: { items: [avatar] },
    fields: [['media-purpose-max-size', 8, [0, 1.1, 9]]],
  },
  {
    page: 'PolicyView', component: PolicyView,
    data: {
      revision: 1, allowed_types: ['application/pdf'], max_file_size: 30 * MiB, max_package_bytes: 120 * MiB,
      max_package_files: 10, max_package_parts: 4, package_ttl_seconds: 900,
      limits: { allowed_types: ['application/pdf'], max_file_size: 80 * MiB, max_package_bytes: 250 * MiB, max_package_files: 30, max_package_parts: 100 },
    },
    fields: [
      ['resource-policy-max-file-size', 80, [0, 1.1, 81]], ['resource-policy-package-size', 250, [0, 1.1, 251]],
      ['resource-policy-package-files', 30, [0, 1.5, 31]], ['resource-policy-package-parts', 100, [0, 1.5, 101]],
      ['resource-policy-package-lifetime', 60, [0, 1.001, 61]],
    ],
  },
] as const;

it.each(examples)('validates numeric limits and units for $page', async ({ component, data, fields }) => {
  const { root, dispose } = await mountForm(component, async path => {
    if (String(path).endsWith('lifecycle-policy')) return Response.json({ revision: 1, upload_ttl_seconds: 60, unreferenced_ttl_seconds: 120, pending_approval_ttl_seconds: 600 });
    if (component !== PurposePolicyCard && String(path).endsWith('upload-purposes')) return Response.json({ items: [] });
    return Response.json(data);
  });
  try {
    for (const [id, valid, invalid] of fields) {
      const input = () => root.querySelector<HTMLInputElement>('#' + id);
      await vi.waitFor(() => expect(input()?.disabled, id).toBe(false));
      await checkNumber(input()!, valid, [...invalid]);
    }
  } finally {
    dispose();
  }
});

it('rejects invalid session values on form submit and preserves an explicit zero grace period', async () => {
  const writes: unknown[] = [];
  const { root, dispose } = await mountForm(SessionSettingsView, async (_path, init) => {
    if (init?.method === 'PUT') writes.push(JSON.parse(String(init.body)));
    return Response.json({ interval_minutes: 30, grace_minutes: 30, version: 1 });
  });
  try {
    const grace = root.querySelector<HTMLInputElement>('#session-grace')!;
    await vi.waitFor(() => expect(grace.disabled).toBe(false));
    for (const value of ['', '1.5', '241', '0']) {
      await fillNumber(grace, value);
      grace.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      if (value !== '0') expect(writes).toHaveLength(0);
    }
    await vi.waitFor(() => expect(writes).toEqual([{ interval_minutes: 30, grace_minutes: 0, expected_version: 1 }]));
  } finally {
    dispose();
  }
});

it('checks storage fallback thresholds and prevents an invalid quota from reaching confirmation', async () => {
  const data = { ...storage, instances: [{ ...storage.instances[0], adapter: 'cos', alert_percent: 80, fallback_limit_bytes: 1024 }] };
  const { root, dispose } = await mountForm(StorageView, async path => String(path).includes('transfer-policy')
    ? Response.json({ code: 'forbidden' }, { status: 403 }) : Response.json(data));
  try {
    const quota = () => root.querySelector<HTMLInputElement>('#storage-quota-fixture-instance')!;
    await vi.waitFor(() => expect(quota()?.disabled).toBe(false));
    expect(quota().placeholder).toBe('1024');
    expect(quota().value).toBe('');
    await checkNumber(root.querySelector<HTMLInputElement>('#storage-alert-fixture-instance')!, 100, [0, 1.5, 101]);
    await fillNumber(quota(), '1024');
    await checkNumber(quota(), 2048, [0, 29, 30.5, Number.MAX_SAFE_INTEGER + 1]);
    await fillNumber(quota(), '2048');
    expect(document.getElementById(quota().getAttribute('aria-describedby')!)?.textContent).toContain('1024');
    await fillNumber(quota(), '1024');
    expect(quota().closest('form')!.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
    await fillNumber(quota(), '29');
    quota().closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await nextTick();
    expect(document.querySelector('.ant-modal')).toBeNull();
  } finally {
    dispose();
  }
});
