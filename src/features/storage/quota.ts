export type { QuotaUnit } from '@stuhelper/sdk/domains/capacity';
export { defaultQuotaUnit, formatQuotaInput as formatQuotaPlaceholder, parseQuotaBytes } from '@stuhelper/sdk/domains/capacity';

/** Display name of a storage adapter; unknown adapters show their identifier. */
export const adapterName = (id: string) => (id === 'bhpan' ? 'BHpan' : id);
