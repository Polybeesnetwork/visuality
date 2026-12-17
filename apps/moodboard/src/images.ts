/** Image intake: type and size checks, plus a bounded thumbnail. Originals are stored unchanged. */
export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
export const THUMBNAIL_EDGE = 512;

export function isAcceptedImage(file: { type: string }): boolean {
  return (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type);
}

/** Scale (width, height) so the longer edge is at most `maxEdge`. Never upscales. */
export function fitSize(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (!(width > 0 && height > 0)) throw new Error('Image has no pixels');
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

import { extractPalette } from './reference';

export type PreparedImage = { original: Blob; thumb: Blob; width: number; height: number; mime: string; palette: string[] };

export async function prepareImage(file: Blob & { type: string }): Promise<PreparedImage> {
  if (!isAcceptedImage(file)) throw new Error('Only PNG, JPEG, WebP and GIF images can be added');
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Images must be 25 MB or smaller');
  const bitmap = await createImageBitmap(file);
  try {
    const small = fitSize(bitmap.width, bitmap.height, THUMBNAIL_EDGE);
    const canvas = document.createElement('canvas');
    canvas.width = small.width;
    canvas.height = small.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Thumbnails are unavailable in this browser');
    context.drawImage(bitmap, 0, 0, small.width, small.height);
    // The palette comes from the thumbnail, so importing stays cheap.
    const palette = extractPalette(context.getImageData(0, 0, small.width, small.height).data);
    const thumb = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create a thumbnail'))), 'image/webp', 0.86);
    });
    return { original: file, thumb, width: bitmap.width, height: bitmap.height, mime: file.type, palette };
  } finally {
    bitmap.close();
  }
}
