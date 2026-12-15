import type { AdminDocument } from './api';

import { createStandaloneApp } from '../../../tests/support/query-app';
import { nextTick, ref } from 'vue';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '#/shared/api/errors';

import DocumentEditor from './DocumentEditor.vue';

const confirm = vi.hoisted(() => vi.fn<(question: string) => Promise<boolean>>());
vi.mock('#/shared/composables/confirm', () => ({ useConfirm: () => confirm }));

const api = vi.hoisted(() => ({
  getVersion: vi.fn(),
  previewPublication: vi.fn(),
  previewVersion: vi.fn(),
  publishVersion: vi.fn(),
  updateDraft: vi.fn(),
}));
vi.mock('./api', async importOriginal => ({
  ...await importOriginal<typeof import('./api')>(),
  useLegalApi: () => api,
  validationIssues: () => [],
}));
vi.mock('#/shared/composables/leave', () => ({ useLeaveGuard: vi.fn() }));
vi.mock('#/shared/format', () => ({
  useFormat: () => ref({ calendarDate: String, number: String }),
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    locale: ref('en-US'),
    t: (key: string, values?: Record<string, string>) =>
      values ? [key, ...Object.values(values)].join(' ') : key,
    te: () => true,
  }),
}));

const draft: AdminDocument = {
  available_locales: ['zh-CN', 'en-US', 'fr-FR', 'ru-RU', 'ja-JP', 'ko-KR', 'es-ES', 'ar-EG'],
  changed_variables: [],
  effective_date: '2026-11-22',
  markdown: 'Original body',
  kind: 'legal',
  locale: 'zh-CN',
  require_reread: false,
  revision: 2,
  slug: 'terms',
  status: 'draft',
  title: 'Original title',
  version: '3.1',
};
const cleanups: Array<() => void> = [];

function publication(revision: number, digest: string, frenchTitle = 'Original French') {
  return {
    revision,
    effective_date: draft.effective_date,
    publication_digest: digest,
    locales: draft.available_locales.map((locale) => ({
      digest,
      locale,
      title: locale === 'fr-FR' ? frenchTitle : `Original ${locale}`,
      html: `<h1>${locale === 'fr-FR' ? frenchTitle : `Original ${locale}`}</h1>`,
    })),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function mount(value = draft) {
  api.getVersion.mockResolvedValueOnce(value);
  const root = document.createElement('div');
  document.body.append(root);
  const app = createStandaloneApp(DocumentEditor, {
    selection: { slug: value.slug, version: value.version },
  });
  app.mount(root);
  cleanups.push(() => {
    app.unmount();
    root.remove();
  });
  await vi.waitFor(() => expect(root.querySelector('textarea, pre')).not.toBeNull());
  return root;
}

function button(label: string, root: ParentNode = document) {
  const matches = [...root.querySelectorAll('button')];
  const found = matches.find((item) => item.textContent?.trim() === label);
  if (!found) throw new Error(`Missing button ${label}`);
  return found;
}

describe('DocumentEditor', () => {
  it('preserves edited text while fetching a conflicting draft and retries with its new revision', async () => {
    const root = await mount();
    api.getVersion.mockResolvedValueOnce({
      ...draft,
      markdown: 'Body saved by another administrator',
      revision: 3,
    });
    api.updateDraft.mockRejectedValueOnce(new ApiError('conflict', false, 409));
    api.updateDraft.mockResolvedValueOnce({ ...draft, markdown: 'My edit', revision: 4 });
    const textarea = root.querySelector('textarea')!;
    textarea.value = 'My edit';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();

    button('page.legal.documents.saveDraft', root).click();
    await vi.waitFor(() => {
      expect(root.textContent).toContain('page.common.compareNotice');
      expect(root.textContent).toContain('Body saved by another administrator');
    });
    expect(textarea.value).toBe('My edit');
    expect(api.getVersion).toHaveBeenNthCalledWith(2, 'terms', '3.1', expect.any(AbortSignal), 'zh-CN');
    expect(api.updateDraft).toHaveBeenCalledTimes(1);

    button('page.legal.documents.saveDraft', root).click();
    await vi.waitFor(() => expect(root.textContent).toContain('page.common.saved'));
    expect(api.updateDraft).toHaveBeenNthCalledWith(
      2,
      'terms',
      '3.1',
      3,
      { effective_date: draft.effective_date, markdown: 'My edit', title: draft.title },
      expect.any(String),
      'zh-CN',
    );
    expect(api.updateDraft.mock.calls[0]?.[4]).not.toBe(api.updateDraft.mock.calls[1]?.[4]);
  });

  it('requires new confirmation when a different language changes after the eight-language preview', async () => {
    const root = await mount();
    const original = 'a'.repeat(64);
    const changed = 'b'.repeat(64);
    api.previewPublication.mockResolvedValueOnce(publication(2, original)).mockResolvedValue(publication(2, changed, 'Changed French'));
    api.publishVersion
      .mockRejectedValueOnce(new ApiError('publication_preview_changed', false, 409))
      .mockResolvedValue({ ...draft, revision: 3, status: 'published' });

    button('page.legal.documents.publish', root).click();
    const confirm = () => button('page.legal.documents.confirmPublish');
    await vi.waitFor(() => expect(confirm().disabled).toBe(false));
    const language = () => document.querySelector<HTMLSelectElement>('#legal-publication-locale')!;
    expect(language().options).toHaveLength(8);
    confirm().click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('page.legal.documents.publicationChanged'));
    expect(api.publishVersion).toHaveBeenCalledExactlyOnceWith('terms', '3.1', 2, { publication_digest: original, require_reread: false }, expect.any(String));
    expect(document.querySelector('iframe')?.getAttribute('sandbox')).toBe('');

    await vi.waitFor(() => expect(language()).not.toBeNull());
    language().value = 'fr-FR';
    language().dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(document.querySelector('iframe')?.getAttribute('srcdoc')).toContain('Changed French'));
    confirm().click();
    await vi.waitFor(() => expect(api.publishVersion).toHaveBeenCalledTimes(2));
    expect(api.previewPublication).toHaveBeenCalledTimes(2);
    expect(api.previewVersion).not.toHaveBeenCalled();
    expect(api.publishVersion).toHaveBeenLastCalledWith('terms', '3.1', 2, { publication_digest: changed, require_reread: false }, expect.any(String));
  });

  it('asks before closing a copy with a new version number', async () => {
    const root = await mount({ ...draft, status: 'published' });
    button('page.legal.documents.copyDraft', root).click();
    await nextTick();
    const input = root.querySelector<HTMLInputElement>('#legal-document-version')!;
    input.value = '3.2';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    confirm.mockReset().mockResolvedValue(false);
    await nextTick();

    button('page.legal.documents.back', root).click();
    await nextTick();

    expect(confirm).toHaveBeenCalledWith('page.common.leaveUnsaved');
    expect(input.value).toBe('3.2');
  });

  it('edits and previews one language with the shared revision, then submits the FAQ reread flag', async () => {
    const faq = { ...draft, slug: 'review-faq', kind: 'help' as const, available_locales: draft.available_locales.slice(0, -1) };
    const root = await mount(faq);
    button('page.legal.documents.publish', root).click();
    await nextTick();
    expect(root.textContent).toContain('ar-EG');
    expect(api.publishVersion).not.toHaveBeenCalled();

    api.getVersion.mockRejectedValueOnce(new ApiError('not_found', false, 404));
    api.getVersion.mockResolvedValueOnce(faq);
    const select = root.querySelector<HTMLSelectElement>('#legal-document-locale')!;
    select.value = 'ar-EG';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await nextTick();
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLSelectElement>('#legal-document-locale')?.value).toBe('ar-EG');
      expect(root.querySelector<HTMLInputElement>('#legal-document-title')?.value).toBe('');
    });
    expect(root.querySelector('#legal-document-date')).toBeNull();
    const title = root.querySelector<HTMLInputElement>('#legal-document-title')!;
    const body = root.querySelector<HTMLTextAreaElement>('textarea')!;
    title.value = 'عنوان';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    body.value = 'النص';
    body.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    api.updateDraft.mockResolvedValueOnce({ ...faq, locale: 'ar-EG', title: title.value, markdown: body.value, revision: 3, available_locales: draft.available_locales });
    button('page.legal.documents.saveDraft', root).click();
    await vi.waitFor(() => expect(root.textContent).toContain('page.common.saved'));
    expect(api.updateDraft).toHaveBeenCalledWith('review-faq', '3.1', 2, { title: 'عنوان', markdown: 'النص' }, expect.any(String), 'ar-EG');

    api.previewPublication.mockResolvedValue(publication(3, 'a'.repeat(64)));
    api.publishVersion.mockResolvedValue({ ...faq, status: 'published', require_reread: true });
    button('page.legal.documents.publish', root).click();
    const confirm = () => button('page.legal.documents.confirmPublish');
    await vi.waitFor(() => expect(confirm().disabled).toBe(false));
    const reread = document.querySelector<HTMLInputElement>('.ant-modal input[type="checkbox"]')!;
    reread.click();
    await nextTick();
    expect(document.querySelector('iframe')?.getAttribute('srcdoc')).toContain('lang="ar-EG" dir="rtl"');
    confirm().click();
    await vi.waitFor(() => expect(api.publishVersion).toHaveBeenCalledWith('review-faq', '3.1', 3, { publication_digest: 'a'.repeat(64), require_reread: true }, expect.any(String)));
  });
});
