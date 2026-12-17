import { describe, expect, it } from 'vitest';
import { emptyDoc, isHttpUrl, validateMoodDoc } from './model';

const now = '2026-01-01T00:00:00.000Z';
const image = {
  id: 'img-1', type: 'image', x: 10, y: 20, w: 320, h: 240, z: 1,
  content: { originalKey: 'orig-img-1', thumbKey: 'thumb-img-1', mime: 'image/png', pixelWidth: 4000, pixelHeight: 3000 },
  createdAt: now, updatedAt: now,
};
const note = { id: 'note-1', type: 'note', x: 0, y: 0, w: 240, h: 140, z: 2, content: { text: 'Idea', color: '#ffe7a3' }, createdAt: now, updatedAt: now };

describe('moodboard document', () => {
  it('starts empty at schema version 1', () => {
    expect(emptyDoc()).toEqual({ schemaVersion: 1, items: [] });
  });

  it('accepts images with keys and notes', () => {
    const doc = validateMoodDoc({ schemaVersion: 1, items: [image, note] });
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
    expect(() => validateMoodDoc({ schemaVersion: 2, items: [] })).toThrow('Unsupported schema version');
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
