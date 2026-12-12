import type { ReadRequest } from '#/shared/composables/async';

import { errorCode } from '#/shared/api/errors';

interface Material {
  id: string;
  type: string;
  size?: number;
}
export type Picture = Material & { tooLarge?: boolean; url?: string };
const inlinePreviewLimit = 15 * 1024 * 1024;

export async function loadReviewPictures(
  materials: Material[],
  fetchMaterial: (id: string, signal: AbortSignal) => Promise<Blob>,
  request: ReadRequest,
): Promise<Picture[] | undefined> {
  const previews: { blob?: Blob; material: Picture; }[] = [];
  for (const material of materials) {
    if (!request.isCurrent()) return;
    if (material.size !== undefined && material.size > inlinePreviewLimit) {
      previews.push({ material: { ...material, tooLarge: true } });
      continue;
    }
    try {
      const blob = await fetchMaterial(material.id, request.signal);
      const actual = { id: material.id, size: blob.size, type: blob.type };
      previews.push(blob.size > inlinePreviewLimit
        ? { material: { ...actual, tooLarge: true } }
        : { material: actual, blob });
    } catch (error) {
      if (errorCode(error) !== 'capacity_exceeded') throw error;
      previews.push({ material: { ...material, tooLarge: true } });
    }
  }
  if (!request.isCurrent()) return;
  // Create object URLs only after the entire authorized read can be displayed.
  return previews.map(({ material, blob }) =>
    blob ? { ...material, url: URL.createObjectURL(blob) } : material);
}

export function revokeReviewPictures(pictures: Picture[]) {
  for (const { url } of pictures) {
    if (url) URL.revokeObjectURL(url);
  }
}
