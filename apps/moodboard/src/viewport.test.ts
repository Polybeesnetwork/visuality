import { describe, expect, it } from 'vitest';
import type { MoodItem } from './model';
import { MAX_ORIGINALS, boardRect, needsOriginal, overlaps, selectOriginals, visibleItems } from './viewport';

const screen = { w: 1000, h: 800 };
const view = { x: 0, y: 0, scale: 1 };

function image(id: string, x: number, y: number, w: number, h: number, pixelWidth = 4000, pixelHeight = 3000, crop?: MoodItem['content']['crop']): MoodItem {
  return {
    id,
    type: 'image',
    boardId: 'root',
    x,
    y,
    w,
    h,
    z: 1,
    content: { originalKey: `orig-${id}`, thumbKey: `thumb-${id}`, mime: 'image/jpeg', pixelWidth, pixelHeight, crop },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('visibleItems', () => {
  it('draws only items that overlap the screen, plus the margin', () => {
    const onScreen = image('on', 100, 100, 320, 240);
    const farRight = image('far', 5000, 100, 320, 240);
    const justOutside = image('edge', 1000 + 150, 100, 100, 100); // inside the 200-unit margin
    expect(visibleItems([onScreen, farRight, justOutside], view, screen, null).map((i) => i.id)).toEqual(['on', 'edge']);
  });

  it('always keeps the selected item, even far off screen', () => {
    const far = image('far', 9000, 9000, 320, 240);
    expect(visibleItems([far], view, screen, 'far')).toHaveLength(1);
  });

  it('follows pan and zoom', () => {
    const item = image('a', 2000, 0, 320, 240);
    expect(visibleItems([item], view, screen, null)).toHaveLength(0);
    // Pan left by 1800 screen px: the item now starts at screen x 200.
    expect(visibleItems([item], { x: -1800, y: 0, scale: 1 }, screen, null)).toHaveLength(1);
    // Zoom out to 0.25: the whole 1000-wide screen covers 4000 board units.
    expect(visibleItems([item], { x: 0, y: 0, scale: 0.25 }, screen, null)).toHaveLength(1);
  });
});

describe('boardRect and overlaps', () => {
  it('converts the screen to board coordinates', () => {
    expect(boardRect({ x: -500, y: 0, scale: 2 }, screen, 0)).toEqual({ left: 250, top: 0, right: 750, bottom: 400 });
  });

  it('treats touching edges as not overlapping', () => {
    const rect = { left: 0, top: 0, right: 100, bottom: 100 };
    expect(overlaps({ x: 100, y: 0, w: 50, h: 50 }, rect)).toBe(false);
    expect(overlaps({ x: 99, y: 0, w: 50, h: 50 }, rect)).toBe(true);
  });
});

describe('needsOriginal', () => {
  it('is false at the default size, where the thumbnail is already sharp', () => {
    // 4000x3000 shown at 320 px wide on a 1x screen: the 512 px thumbnail is plenty.
    expect(needsOriginal(image('a', 0, 0, 320, 240), 1, 1)).toBe(false);
  });

  it('is true once the image is zoomed past the thumbnail resolution', () => {
    // 320 * 2 = 640 device px, more than the 512 px thumbnail.
    expect(needsOriginal(image('a', 0, 0, 320, 240), 2, 1)).toBe(true);
  });

  it('accounts for the device pixel ratio', () => {
    expect(needsOriginal(image('a', 0, 0, 320, 240), 1, 2)).toBe(true);
  });

  it('compares the visible part after cropping', () => {
    // Keep half the width: the thumbnail's visible part is 256 px, the item shows 320 px, so detail is needed.
    const cropped = image('a', 0, 0, 320, 240, 4000, 3000, { left: 0.25, top: 0, right: 0.25, bottom: 0 });
    expect(needsOriginal(cropped, 1, 1)).toBe(true);
  });

  it('is false when the original is no bigger than the thumbnail', () => {
    expect(needsOriginal(image('a', 0, 0, 320, 240, 400, 300), 4, 2)).toBe(false);
  });

  it('is false for notes', () => {
    const note: MoodItem = { ...image('n', 0, 0, 240, 140), type: 'note', content: { text: 'x' } };
    expect(needsOriginal(note, 4, 2)).toBe(false);
  });
});

describe('selectOriginals', () => {
  it('chooses only visible items that need detail', () => {
    const zoomedIn = image('in', 0, 0, 320, 240);
    const offscreen = image('off', 9000, 0, 320, 240);
    const selected = selectOriginals([zoomedIn, offscreen], { x: 0, y: 0, scale: 3 }, screen, 1);
    expect([...selected]).toEqual(['in']);
  });

  it('caps the number of originals and prefers the largest on screen', () => {
    // Twenty items in a 1000-unit area; widths grow with i, so the widest six are i14..i19.
    const items = Array.from({ length: 20 }, (_, i) => image(`i${String(i).padStart(2, '0')}`, (i % 5) * 200, Math.floor(i / 5) * 200, 100 + i * 10, 80));
    const selected = selectOriginals(items, { x: 0, y: 0, scale: 4 }, { w: 4000, h: 4000 }, 1);
    expect(selected.size).toBe(MAX_ORIGINALS);
    expect([...selected].sort()).toEqual(['i14', 'i15', 'i16', 'i17', 'i18', 'i19']);
  });

  it('chooses nothing when every item is at thumbnail size', () => {
    const items = [image('a', 0, 0, 320, 240), image('b', 400, 0, 320, 240)];
    expect(selectOriginals(items, view, screen, 1).size).toBe(0);
  });
});
