import { NO_CROP, type MoodItem } from './model';
import { fitSize, THUMBNAIL_EDGE } from './images';

/** Board pan and zoom: a board point p is drawn at screen point view.x + p * view.scale. */
export type View = { x: number; y: number; scale: number };
/** Size of the visible board area, in CSS pixels. */
export type Screen = { w: number; h: number };
export type BoardRect = { left: number; top: number; right: number; bottom: number };

/** Most originals decoded at once. Each decoded 4000 px image is about 64 MB, so this caps memory. */
export const MAX_ORIGINALS = 6;
/** Extra board units around the screen, so items just off the edge are ready before they scroll in. */
export const CULL_MARGIN = 200;

/** The part of the board on screen, in board coordinates, widened by `margin` on every side. */
export function boardRect(view: View, screen: Screen, margin = CULL_MARGIN): BoardRect {
  return {
    left: (0 - view.x) / view.scale - margin,
    top: (0 - view.y) / view.scale - margin,
    right: (screen.w - view.x) / view.scale + margin,
    bottom: (screen.h - view.y) / view.scale + margin,
  };
}

export function overlaps(item: Pick<MoodItem, 'x' | 'y' | 'w' | 'h'>, rect: BoardRect): boolean {
  return item.x < rect.right && item.x + item.w > rect.left && item.y < rect.bottom && item.y + item.h > rect.top;
}

/** Items to draw. Items off screen are not drawn at all; the selected item always is, so the transformer stays attached. */
export function visibleItems(items: MoodItem[], view: View, screen: Screen, selectedId: string | null): MoodItem[] {
  const rect = boardRect(view, screen);
  return items.filter((item) => item.id === selectedId || overlaps(item, rect));
}

/**
 * True when the original holds more detail than the thumbnail can show at this zoom.
 * Compares the on-screen width of the visible (uncropped) part, in device pixels, with the thumbnail's pixel width for the same part.
 */
export function needsOriginal(item: MoodItem, scale: number, devicePixelRatio: number): boolean {
  if (item.type !== 'image') return false;
  const { pixelWidth, pixelHeight, crop } = item.content;
  if (!pixelWidth || !pixelHeight) return false;
  const edges = crop ?? NO_CROP;
  const keep = 1 - edges.left - edges.right;
  const thumb = fitSize(pixelWidth, pixelHeight, THUMBNAIL_EDGE);
  if (pixelWidth <= thumb.width) return false; // the thumbnail is already the full image
  const shownPixels = item.w * scale * devicePixelRatio;
  return shownPixels > thumb.width * keep;
}

/**
 * Which items should show their original this frame: visible, needing detail, largest on screen first, capped at MAX_ORIGINALS.
 * Everything else keeps its thumbnail.
 */
export function selectOriginals(items: MoodItem[], view: View, screen: Screen, devicePixelRatio: number): Set<string> {
  const rect = boardRect(view, screen, 0);
  const candidates = items
    .filter((item) => overlaps(item, rect) && needsOriginal(item, view.scale, devicePixelRatio))
    .sort((a, b) => b.w * b.h - a.w * a.h || a.id.localeCompare(b.id))
    .slice(0, MAX_ORIGINALS);
  return new Set(candidates.map((item) => item.id));
}
