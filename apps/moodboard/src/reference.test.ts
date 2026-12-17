import { describe, expect, it } from 'vitest';
import { ARRANGE_GAP, arrangeItems, extractPalette, fromHex, hueOf, sampleIndex, toHex } from './reference';
import type { MoodItem } from './model';

/** Builds RGBA bytes from a list of [r, g, b] pixels. */
const rgba = (pixels: Array<[number, number, number, number?]>) => Uint8ClampedArray.from(pixels.flatMap(([r, g, b, a = 255]) => [r, g, b, a]));

describe('extractPalette', () => {
  it('returns the exact colours of a three-band image', () => {
    const red: [number, number, number] = [255, 0, 0];
    const green: [number, number, number] = [0, 255, 0];
    const blue: [number, number, number] = [0, 0, 255];
    const pixels = [...Array(40).fill(red), ...Array(30).fill(green), ...Array(30).fill(blue)];
    expect(extractPalette(rgba(pixels), 3).sort()).toEqual(['#0000ff', '#00ff00', '#ff0000']);
  });

  it('orders colours by how much of the image they cover', () => {
    const pixels = [...Array(70).fill([10, 20, 30]), ...Array(30).fill([200, 210, 220])];
    expect(extractPalette(rgba(pixels), 2)).toEqual(['#0a141e', '#c8d2dc']);
  });

  it('never returns more colours than asked for, and ignores transparent pixels', () => {
    const pixels = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255]] as Array<[number, number, number]>;
    expect(extractPalette(rgba(pixels), 2)).toHaveLength(2);
    expect(extractPalette(rgba([[255, 0, 0, 0], [0, 0, 255, 10]]), 3)).toEqual([]);
  });

  it('returns nothing for an empty image', () => {
    expect(extractPalette(new Uint8ClampedArray(0), 6)).toEqual([]);
  });

  it('is deterministic for the same pixels', () => {
    const pixels = Array.from({ length: 200 }, (_, i) => [(i * 37) % 256, (i * 91) % 256, (i * 53) % 256] as [number, number, number]);
    expect(extractPalette(rgba(pixels), 6)).toEqual(extractPalette(rgba(pixels), 6));
  });
});

describe('colour helpers', () => {
  it('round-trips hex colours', () => {
    expect(toHex(255, 128, 0)).toBe('#ff8000');
    expect(fromHex('#ff8000')).toEqual([255, 128, 0]);
    expect(fromHex('red')).toBeUndefined();
  });

  it('gives the hue of primary colours', () => {
    expect(hueOf('#ff0000')).toBe(0);
    expect(hueOf('#00ff00')).toBe(120);
    expect(hueOf('#0000ff')).toBe(240);
    expect(hueOf('#777777')).toBe(0);
  });
});

describe('sampleIndex', () => {
  it('maps a click to the pixel under it', () => {
    // 4 x 2 image; the click at 10% across, 75% down is column 0, row 1.
    expect(sampleIndex(4, 2, 0.1, 0.75, false, false)).toBe((1 * 4 + 0) * 4);
  });

  it('mirrors the click when the image is flipped', () => {
    expect(sampleIndex(4, 2, 0.1, 0.25, true, false)).toBe((0 * 4 + 3) * 4);
    expect(sampleIndex(4, 2, 0.1, 0.25, false, true)).toBe((1 * 4 + 0) * 4);
  });

  it('stays inside the image at the far edges', () => {
    expect(sampleIndex(4, 2, 1, 1, false, false)).toBe((1 * 4 + 3) * 4);
    expect(sampleIndex(4, 2, -5, 9, false, false)).toBe((1 * 4 + 0) * 4);
  });
});

const item = (id: string, w: number, h: number, createdAt: string, palette?: string[]): MoodItem => ({
  id, type: 'image', boardId: 'root', x: 0, y: 0, w, h, z: 1,
  content: { originalKey: `o-${id}`, thumbKey: `t-${id}`, mime: 'image/png', pixelWidth: w, pixelHeight: h, palette },
  createdAt, updatedAt: createdAt,
});

describe('arrangeItems', () => {
  const items = [
    item('a', 300, 200, '2026-01-01T00:00:00.000Z', ['#ff0000']),
    item('b', 200, 300, '2026-01-02T00:00:00.000Z', ['#0000ff']),
    item('c', 320, 240, '2026-01-03T00:00:00.000Z', ['#00ff00']),
    item('d', 250, 250, '2026-01-04T00:00:00.000Z'),
    item('e', 260, 180, '2026-01-05T00:00:00.000Z', ['#ff8000']),
  ];

  it('is deterministic: the same items always get the same positions', () => {
    expect(arrangeItems(items)).toEqual(arrangeItems([...items].reverse()));
  });

  it('never overlaps items and keeps the gap', () => {
    const placed = arrangeItems(items);
    const size = new Map(items.map((i) => [i.id, i]));
    for (const [index, first] of placed.entries()) {
      for (const second of placed.slice(index + 1)) {
        const a = size.get(first.id)!;
        const b = size.get(second.id)!;
        const apart = first.x + a.w + ARRANGE_GAP <= second.x || second.x + b.w + ARRANGE_GAP <= first.x || first.y + a.h + ARRANGE_GAP <= second.y || second.y + b.h + ARRANGE_GAP <= first.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('orders by colour hue, then creation time: uncoloured items sit with red and keep their date order', () => {
    const placed = arrangeItems(items, 1); // one column: top to bottom
    const order = [...placed].sort((p, q) => p.y - q.y).map((p) => p.id);
    expect(order).toEqual(['a', 'd', 'e', 'c', 'b']);
  });

  it('returns nothing for no items', () => {
    expect(arrangeItems([])).toEqual([]);
  });
});
