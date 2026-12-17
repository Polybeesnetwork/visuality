import type { MoodItem } from './model';

/** Reference-mode helpers: palette extraction, colour sampling, and deterministic arrangement. All pure, so they are unit tested. */

export const PALETTE_SIZE = 6;
export const MAX_PALETTE = 8;
/** Gap between arranged items, in board units. */
export const ARRANGE_GAP = 24;

const hex = (value: number): string => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
export const toHex = (r: number, g: number, b: number): string => `#${hex(r)}${hex(g)}${hex(b)}`;

export function fromHex(color: string): [number, number, number] | undefined {
  const match = /^#([\da-f]{6})$/i.exec(color);
  if (!match) return undefined;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type Pixel = [number, number, number];

/**
 * Median cut: repeatedly split the box with the widest colour range at its median, then average each box.
 * Input is RGBA bytes (as from getImageData). Transparent pixels (alpha below 128) are ignored.
 * Returns up to `count` colours, most common first. Deterministic for the same input.
 */
export function extractPalette(rgba: ArrayLike<number>, count = PALETTE_SIZE): string[] {
  const pixels: Pixel[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] >= 128) pixels.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  }
  if (pixels.length === 0 || count < 1) return [];

  // Few enough distinct colours: return them exactly, most common first. Median cut would blend them.
  const frequency = new Map<string, { color: string; n: number }>();
  for (const [r, g, b] of pixels) {
    const color = toHex(r, g, b);
    const entry = frequency.get(color);
    if (entry) entry.n += 1;
    else frequency.set(color, { color, n: 1 });
  }
  if (frequency.size <= count) {
    return [...frequency.values()].sort((a, b) => b.n - a.n || a.color.localeCompare(b.color)).map((entry) => entry.color);
  }

  let boxes: Pixel[][] = [pixels];
  while (boxes.length < count) {
    // Split the box whose widest channel spans the most values.
    let target = -1;
    let widest = -1;
    boxes.forEach((box, index) => {
      if (box.length < 2) return;
      const span = Math.max(...channelRange(box));
      if (span > widest) {
        widest = span;
        target = index;
      }
    });
    if (target < 0 || widest === 0) break;
    const box = boxes[target];
    const ranges = channelRange(box);
    const channel = ranges.indexOf(Math.max(...ranges));
    const sorted = [...box].sort((a, b) => a[channel] - b[channel] || a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    const mid = sorted.length >> 1;
    boxes = [...boxes.slice(0, target), sorted.slice(0, mid), sorted.slice(mid), ...boxes.slice(target + 1)];
  }

  return boxes
    .map((box) => ({ box, average: average(box) }))
    .sort((a, b) => b.box.length - a.box.length || a.average.join().localeCompare(b.average.join()))
    .map(({ average: [r, g, b] }) => toHex(r, g, b));
}

function channelRange(box: Pixel[]): [number, number, number] {
  const min: Pixel = [255, 255, 255];
  const max: Pixel = [0, 0, 0];
  for (const pixel of box) {
    for (let c = 0; c < 3; c += 1) {
      if (pixel[c] < min[c]) min[c] = pixel[c];
      if (pixel[c] > max[c]) max[c] = pixel[c];
    }
  }
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

function average(box: Pixel[]): Pixel {
  const sum: Pixel = [0, 0, 0];
  for (const pixel of box) {
    sum[0] += pixel[0];
    sum[1] += pixel[1];
    sum[2] += pixel[2];
  }
  return [sum[0] / box.length, sum[1] / box.length, sum[2] / box.length];
}

/**
 * Index into an RGBA buffer for a point the user clicked on a displayed image.
 * The click is given as a fraction (0 to 1) of the displayed width and height; a flipped image is mirrored before sampling.
 */
export function sampleIndex(width: number, height: number, fx: number, fy: number, flipH: boolean, flipV: boolean): number {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const x = Math.min(width - 1, Math.floor(clamp(flipH ? 1 - fx : fx) * width));
  const y = Math.min(height - 1, Math.floor(clamp(flipV ? 1 - fy : fy) * height));
  return (y * width + x) * 4;
}

/** Hue in degrees (0 to 360) of a hex colour; 0 for greys and invalid input. Used to order items by colour. */
export function hueOf(color: string | undefined): number {
  const rgb = color ? fromHex(color) : undefined;
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((value) => value / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return (hue * 60 + 360) % 360;
}

/**
 * Masonry arrangement: items go into the shortest of a fixed number of columns, in colour order (dominant hue of the palette),
 * then creation order, then ID. The same items always get the same positions.
 */
export function arrangeItems(items: MoodItem[], columns = 0): Array<{ id: string; x: number; y: number }> {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => hueOf(a.content.palette?.[0]) - hueOf(b.content.palette?.[0]) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const columnCount = columns > 0 ? columns : Math.max(1, Math.ceil(Math.sqrt(items.length)));
  const cellWidth = Math.max(...items.map((item) => item.w)) + ARRANGE_GAP;
  const heights = Array.from({ length: columnCount }, () => 0);
  return sorted.map((item) => {
    let column = 0;
    for (let c = 1; c < columnCount; c += 1) if (heights[c] < heights[column]) column = c;
    const placed = { id: item.id, x: column * cellWidth, y: heights[column] };
    heights[column] += item.h + ARRANGE_GAP;
    return placed;
  });
}
