<script setup lang="ts">
import type { RenderTask } from 'pdfjs-dist';

import { markRaw, onMounted, onScopeDispose, ref, useId, useTemplateRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Space, Spin } from 'ant-design-vue';
import { AnnotationMode, getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import { useScopedQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
const _instanceId = useId();

const props = defineProps<{ file: Blob; filename: string }>();
const { t } = useI18n();
const format = useFormat();

const page = ref(1);
const surface = useTemplateRef<HTMLCanvasElement>('surface');
const painted = ref(false);
const failed = ref(false);

let activeLoading: ReturnType<typeof getDocument> | undefined;
const pdf = useScopedQuery(
  (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'resources', 'PdfPreview', 'pdf', _instanceId],
  async (signal) => {
    GlobalWorkerOptions.workerSrc = workerUrl;
    const data = new Uint8Array(await props.file.arrayBuffer());
    signal.throwIfAborted();
    // Render pixels without exposing document actions or form controls to the app.
    const loading = getDocument({ data, maxImageSize: 32_000_000, canvasMaxAreaInBytes: 16 * 1024 * 1024, stopAtErrors: true });
    activeLoading = loading;
    signal.addEventListener('abort', () => { void loading.destroy(); }, { once: true });
    return markRaw(await loading.promise);
  },
  { gcTime: 0, structuralSharing: false },
);
onScopeDispose(() => {
  void activeLoading?.destroy();
  activeLoading = undefined;
});
onMounted(pdf.reload);

watch([pdf.data, page, surface], async ([document, number, canvas], _, onCleanup) => {
  if (!document || !canvas) return;
  painted.value = false;
  failed.value = false;
  let current = true;
  let drawing: RenderTask | undefined;
  onCleanup(() => { current = false; drawing?.cancel(); });
  try {
    const sheet = await document.getPage(number);
    if (!current) return;
    const { width, height } = sheet.getViewport({ scale: 1 });
    const viewport = sheet.getViewport({ scale: Math.min(2, 1600 / Math.max(width, height)) });
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    drawing = sheet.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE });
    await drawing.promise;
    if (current) painted.value = true;
  } catch {
    if (current) failed.value = true;
  }
}, { flush: 'post' });
</script>

<template>
  <section class="flex min-w-0 flex-col gap-3 rounded border p-3" :aria-busy="!failed && pdf.status.value !== 'error' && !painted">
    <Alert v-if="failed || pdf.status.value === 'error'" show-icon type="warning" :message="t('page.resources.previewFailed')" />
    <Spin v-else-if="!painted" />
    <canvas v-show="painted" :key="page" ref="surface" role="img" :aria-label="filename" class="max-w-full self-center border"></canvas>
    <Space v-if="pdf.data.value && pdf.data.value.numPages > 1" wrap>
      <Button size="small" :disabled="page <= 1" @click="page--">{{ t('page.moderation.previous') }}</Button>
      <span role="status">{{ t('page.resources.previewPage', { page: format.number(page), total: format.number(pdf.data.value.numPages) }) }}</span>
      <Button size="small" :disabled="page >= pdf.data.value.numPages" @click="page++">{{ t('page.moderation.next') }}</Button>
    </Space>
  </section>
</template>
