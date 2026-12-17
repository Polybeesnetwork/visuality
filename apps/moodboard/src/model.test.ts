import { describe, expect, it } from 'vitest';
import { emptyDoc, isHttpUrl, referencedBlobKeys, validateMoodDoc } from './model';

const now = '2026-01-01T00:00:00.000Z';
const image = {
  id: 'img-1', type: 'image', x: 10, y: 20, w: 320, h: 240, z: 1,
  content: { originalKey: 'orig-img-1', thumbKey: 'thumb-img-1', mime: 'image/png', pixelWidth: 4000, pixelHeight: 3000 },
  createdAt: now, updatedAt: now,
};
const note = { id: 'note-1', type: 'note', x: 0, y: 0, w: 240, h: 140, z: 2, content: { text: 'Idea', color: '#ffe7a3' }, createdAt: now, updatedAt: now };

describe('moodboard document', () => {
  it('starts empty at schema version 2, with the main board', () => {
    expect(emptyDoc()).toEqual({ schemaVersion: 2, boards: [{ id: 'root', title: 'Main board', parentId: null }], items: [] });
  });

  it('migrates a version 1 document onto the main board', () => {
    const doc = validateMoodDoc({ schemaVersion: 1, items: [image, note] });
    expect(doc.schemaVersion).toBe(2);
    expect(doc.boards.map((board) => board.id)).toEqual(['root']);
    expect(doc.items.map((item) => item.boardId)).toEqual(['root', 'root']);
  });

  it('accepts images with keys and notes', () => {
    const doc = validateMoodDoc({ schemaVersion: 2, boards: [{ id: 'root', title: 'Main', parentId: null }], items: [{ ...image, boardId: 'root' }, { ...note, boardId: 'root' }] });
    expect(doc.items.map((item) => item.type)).toEqual(['image', 'note']);
  });

  it('keeps provenance fields as plain strings', () => {
    const doc = validateMoodDoc({ schemaVersion: 1, items: [{ ...image, source: { url: 'https://example.com/a', author: 'Ada', date: '2026-01-02', note: 'Spring palette' } }] });
    expect(doc.items[0].source).toEqual({ url: 'https://example.com/a', author: 'Ada', date: '2026-01-02', note: 'Spring palette' });
  });

  it('rejects images without their stored blobs', () => {
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...image, content: { ...image.content, thumbKey: undefined } }] })).toThrow('missing its thumbnail');
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...image, content: { ...image.content, mime: 'image/svg+xml' } }] })).toThrow('unsupported image type');
  });

  it('rejects unsafe geometry, duplicates and unknown versions', () => {
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...note, x: Infinity }] })).toThrow('unsafe x');
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...note, w: 0 }] })).toThrow('unsafe w');
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [note, note] })).toThrow('duplicate ID');
    expect(() => validateMoodDoc({ schemaVersion: 3, boards: [], items: [] })).toThrow('Unsupported schema version');
  });

  it('rejects malformed source objects', () => {
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...note, source: 'https://example.com' }] })).toThrow('invalid source');
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...note, source: { author: 42 } }] })).toThrow('invalid source author');
  });
});

describe('source URLs', () => {
  it('allows only absolute http and https links', () => {
    expect(isHttpUrl('https://example.com/page')).toBe(true);
    expect(isHttpUrl('http://example.com')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('data:text/html,hi')).toBe(false);
    expect(isHttpUrl('/relative/path')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });
});

describe('image crop', () => {
  it('accepts a crop on images and rejects it on notes', () => {
    const doc = validateMoodDoc({ schemaVersion: 1, items: [{ ...image, content: { ...image.content, crop: { left: 0.1, top: 0, right: 0.2, bottom: 0 } } }] });
    expect(doc.items[0].content.crop).toEqual({ left: 0.1, top: 0, right: 0.2, bottom: 0 });
    expect(() => validateMoodDoc({ schemaVersion: 1, items: [{ ...note, content: { text: 'x', crop: { left: 0, top: 0, right: 0, bottom: 0 } } }] })).toThrow('cannot be cropped');
  });

  it('rejects crops that are out of range or remove the whole image', () => {
    const crop = (c: object) => ({ schemaVersion: 1, items: [{ ...image, content: { ...image.content, crop: c } }] });
    expect(() => validateMoodDoc(crop({ left: 1, top: 0, right: 0, bottom: 0 }))).toThrow('invalid crop left');
    expect(() => validateMoodDoc(crop({ left: 0.5, top: 0, right: 0.5, bottom: 0 }))).toThrow('whole image');
  });
});

describe('nested boards and tags (schema version 2)', () => {
  const root = { id: 'root', title: 'Main', parentId: null };
  const child = { id: 'child', title: 'Sub', parentId: 'root' };
  const card = { id: 'card', type: 'board', boardId: 'root', x: 0, y: 0, w: 260, h: 140, z: 3, content: { boardId: 'child' }, createdAt: now, updatedAt: now };
  const v2 = (overrides: Record<string, unknown>) => ({ schemaVersion: 2, boards: [root, child], items: [{ ...note, boardId: 'root' }], ...overrides });

  it('accepts a board card that opens its child board', () => {
    const doc = validateMoodDoc(v2({ items: [card] }));
    expect(doc.items[0].content.boardId).toBe('child');
  });

  it('rejects an item on a board that does not exist', () => {
    expect(() => validateMoodDoc(v2({ items: [{ ...note, boardId: 'missing' }] }))).toThrow('does not exist');
  });

  it('rejects a board card that opens a board which is not its child', () => {
    expect(() => validateMoodDoc(v2({ boards: [root, child, { id: 'other', title: 'Other', parentId: null }] }))).toThrow('has no parent');
    expect(() => validateMoodDoc(v2({ items: [{ ...card, content: { boardId: 'root' } }] }))).toThrow('not its child');
  });

  it('rejects board trees that are not rooted, have dangling parents, or loop', () => {
    expect(() => validateMoodDoc(v2({ boards: [child] }))).toThrow('main board is missing');
    expect(() => validateMoodDoc(v2({ boards: [root, { id: 'x', title: 'X', parentId: 'nope' }] }))).toThrow('has no parent');
    expect(() => validateMoodDoc(v2({ boards: [root, { id: 'a', title: 'A', parentId: 'b' }, { id: 'b', title: 'B', parentId: 'a' }] }))).toThrow('inside itself');
  });

  it('rejects duplicate board IDs and a missing list', () => {
    expect(() => validateMoodDoc(v2({ boards: [root, root] }))).toThrow('duplicated');
    expect(() => validateMoodDoc({ schemaVersion: 2, items: [] })).toThrow('Boards must be an array');
  });

  it('keeps tags and rejects bad tag lists', () => {
    const doc = validateMoodDoc(v2({ items: [{ ...note, boardId: 'root', content: { text: 'x', tags: ['palette', 'spring'] } }] }));
    expect(doc.items[0].content.tags).toEqual(['palette', 'spring']);
    expect(() => validateMoodDoc(v2({ items: [{ ...note, boardId: 'root', content: { text: 'x', tags: 'palette' } }] }))).toThrow('invalid tag list');
    expect(() => validateMoodDoc(v2({ items: [{ ...note, boardId: 'root', content: { text: 'x', tags: [''] } }] }))).toThrow('invalid tag');
  });

  it('lists the keys of stored blobs so orphan cleanup keeps them', () => {
    const image2 = { ...image, boardId: 'root' };
    expect([...referencedBlobKeys(validateMoodDoc(v2({ items: [image2] })))].sort()).toEqual(['orig-img-1', 'thumb-img-1']);
  });
});

describe('reference fields (schema version 2)', () => {
  const root = { id: 'root', title: 'Main', parentId: null };
  const v2 = (item: Record<string, unknown>) => ({ schemaVersion: 2, boards: [root], items: [{ ...image, boardId: 'root', ...item }] });
  const withContent = (content: Record<string, unknown>) => v2({ content: { ...image.content, ...content } });

  it('keeps flips, grayscale and a palette on images', () => {
    const doc = validateMoodDoc(withContent({ flipH: true, flipV: false, grayscale: true, palette: ['#ff0000', '#00ff00'] }));
    expect(doc.items[0].content).toMatchObject({ flipH: true, flipV: false, grayscale: true, palette: ['#ff0000', '#00ff00'] });
  });

  it('rejects malformed reference fields', () => {
    expect(() => validateMoodDoc(withContent({ flipH: 'yes' }))).toThrow('invalid flipH');
    expect(() => validateMoodDoc(withContent({ grayscale: 1 }))).toThrow('invalid grayscale');
    expect(() => validateMoodDoc(withContent({ palette: ['red'] }))).toThrow('invalid palette');
    expect(() => validateMoodDoc(withContent({ palette: Array(9).fill('#000000') }))).toThrow('invalid palette');
  });

  it('does not allow reference fields on notes', () => {
    expect(() => validateMoodDoc(v2({ type: 'note', content: { text: 'x', grayscale: true } }))).toThrow('cannot be cropped, flipped, or given a palette');
  });
});
