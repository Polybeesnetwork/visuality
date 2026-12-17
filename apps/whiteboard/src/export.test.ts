import { describe, expect, it } from 'vitest';
import { boardToSvg, getBoardBounds } from './export';
import type { BoardItem } from './document';

const note: BoardItem = { id: 'x', type: 'note', x: 10, y: 20, w: 120, h: 80, z: 1, content: { text: '<script>alert(1)</script> & hello', color: '#ffe7a3' }, createdAt: '2026-01-01', updatedAt: '2026-01-01' };

describe('whiteboard export', () => {
  it('exports a full-board viewBox including offscreen connector points', () => {
    const connector: BoardItem = { ...note, id: 'c', type: 'connector', x: 250, y: -30, content: { points: [0, 0, 500, 80], color: '#617e6b' } };
    const bounds = getBoardBounds([note, connector]);
    expect(bounds.x).toBeLessThanOrEqual(10);
    expect(bounds.y).toBeLessThan(-30);
    expect(bounds.width).toBeGreaterThan(700);
  });

  it('escapes untrusted note text and emits vector shapes rather than HTML', () => {
    const svg = boardToSvg([note]);
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; hello');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('foreignObject');
    expect(svg).toContain('<rect');
  });

  it('exports ellipse shapes as centred SVG ellipses', () => {
    const ellipse: BoardItem = { ...note, id: 'e', type: 'shape', x: 100, y: 50, w: 200, h: 100, content: { color: '#c9d8f2', shape: 'ellipse' } };
    const svg = boardToSvg([ellipse]);
    expect(svg).toContain('<ellipse cx="200" cy="100" rx="100" ry="50"');
    expect(svg).not.toContain('<rect x="100"');
  });
});
