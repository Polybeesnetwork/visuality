import { describe, expect, it } from 'vitest';
import { parseTags, searchItems } from './search';
import type { MoodDoc } from './model';

const now = '2026-01-01T00:00:00.000Z';
const base = { x: 0, y: 0, w: 100, h: 80, z: 1, createdAt: now, updatedAt: now };
const doc: MoodDoc = {
  schemaVersion: 2,
  boards: [
    { id: 'root', title: 'Main', parentId: null },
    { id: 'kyoto', title: 'Kyoto trip', parentId: 'root' },
  ],
  items: [
    { ...base, id: 'a', type: 'note', boardId: 'root', content: { text: 'Lantern colours', tags: ['palette'] } },
    { ...base, id: 'b', type: 'note', boardId: 'root', content: { text: 'Typography' }, source: { url: 'https://example.com/type', author: 'Ada Lovelace', date: '2026-03-14' } },
    { ...base, id: 'c', type: 'board', boardId: 'root', content: { boardId: 'kyoto' } },
    { ...base, id: 'd', type: 'note', boardId: 'kyoto', content: { text: 'Temple gate' } },
  ],
};

describe('search', () => {
  it('finds items by text, tags, author, URL host and date', () => {
    expect(searchItems(doc, 'lantern').map((item) => item.id)).toEqual(['a']);
    expect(searchItems(doc, 'palette').map((item) => item.id)).toEqual(['a']);
    expect(searchItems(doc, 'lovelace').map((item) => item.id)).toEqual(['b']);
    expect(searchItems(doc, 'example.com').map((item) => item.id)).toEqual(['b']);
    expect(searchItems(doc, '2026-03').map((item) => item.id)).toEqual(['b']);
  });

  it('finds a board card by the name of the board it opens', () => {
    expect(searchItems(doc, 'kyoto').map((item) => item.id)).toEqual(['c']);
  });

  it('matches every word, in any order, across fields', () => {
    expect(searchItems(doc, 'ada typography').map((item) => item.id)).toEqual(['b']);
    expect(searchItems(doc, 'typography lantern')).toEqual([]);
  });

  it('finds nothing for an empty or blank query', () => {
    expect(searchItems(doc, '')).toEqual([]);
    expect(searchItems(doc, '   ')).toEqual([]);
  });
});

describe('parseTags', () => {
  it('trims, drops empty and repeated tags', () => {
    expect(parseTags(' palette, , spring ,palette,')).toEqual(['palette', 'spring']);
    expect(parseTags('')).toEqual([]);
  });

  it('enforces the tag limits', () => {
    expect(() => parseTags('x'.repeat(41))).toThrow('40 characters');
    expect(() => parseTags(Array.from({ length: 21 }, (_, i) => `t${i}`).join(','))).toThrow('up to 20 tags');
  });
});
