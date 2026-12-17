import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, decodeBackup, encodeBackup } from './backup';
import type { MoodDoc } from './model';

const now = '2026-01-01T00:00:00.000Z';
const doc: MoodDoc = {
  schemaVersion: 2,
  boards: [{ id: 'root', title: 'Main board', parentId: null }],
  items: [
    { id: 'img-1', type: 'image', boardId: 'root', x: 0, y: 0, w: 100, h: 80, z: 1, content: { originalKey: 'orig-img-1', thumbKey: 'thumb-img-1', mime: 'image/png', pixelWidth: 1, pixelHeight: 1 }, createdAt: now, updatedAt: now },
    { id: 'note-1', type: 'note', boardId: 'root', x: 200, y: 40, w: 240, h: 140, z: 2, content: { text: 'Idea' }, source: { url: 'https://example.com/ref', author: 'Ada' }, createdAt: now, updatedAt: now },
  ],
};

function store(): Map<string, Blob> {
  return new Map([
    ['orig-img-1', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })],
    ['thumb-img-1', new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })],
  ]);
}

describe('moodboard backup', () => {
  it('round-trips the document, sources, and every referenced image', async () => {
    const blobs = store();
    const backup = await encodeBackup(doc, async (key) => blobs.get(key));
    expect(backup.format).toBe(BACKUP_FORMAT);

    const restored = decodeBackup(JSON.stringify(backup));
    expect(restored.doc).toEqual(doc);
    expect(Object.keys(restored.blobs).sort()).toEqual(['orig-img-1', 'thumb-img-1']);
    expect(restored.blobs['orig-img-1'].type).toBe('image/png');
    expect(new Uint8Array(await restored.blobs['orig-img-1'].arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71]));
  });

  it('refuses to create a backup when image data is missing', async () => {
    await expect(encodeBackup(doc, async () => undefined)).rejects.toThrow('Image data is missing');
  });

  it('rejects files that are not backups, or that smuggle unsafe content', async () => {
    expect(() => decodeBackup('{"hello":1}')).toThrow('not a moodboard backup');
    expect(() => decodeBackup('not json')).toThrow('not valid JSON');

    const backup = await encodeBackup(doc, async (key) => store().get(key));
    const withScript = { ...backup, blobs: { ...backup.blobs, 'orig-img-1': 'data:text/html;base64,PHNjcmlwdD4=' } };
    expect(() => decodeBackup(JSON.stringify(withScript))).toThrow('not a supported image');

    const extra = { ...backup, blobs: { ...backup.blobs, 'orphan-key': backup.blobs['orig-img-1'] } };
    expect(() => decodeBackup(JSON.stringify(extra))).toThrow('no item uses');

    const missing = { ...backup, blobs: { 'orig-img-1': backup.blobs['orig-img-1'] } };
    expect(() => decodeBackup(JSON.stringify(missing))).toThrow('missing image data');

    const wrongType = { ...backup, blobs: { ...backup.blobs, 'orig-img-1': 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } };
    expect(() => decodeBackup(JSON.stringify(wrongType))).toThrow('does not match its declared type');
  });
});

describe('backups from the previous release', () => {
  it('restores a version 1 backup onto the main board', () => {
    const legacy = {
      format: BACKUP_FORMAT,
      schemaVersion: 1,
      doc: { schemaVersion: 1, items: [{ id: 'note-1', type: 'note', x: 0, y: 0, w: 240, h: 140, z: 1, content: { text: 'Old' }, createdAt: now, updatedAt: now }] },
      blobs: {},
    };
    const restored = decodeBackup(JSON.stringify(legacy));
    expect(restored.doc.schemaVersion).toBe(2);
    expect(restored.doc.boards.map((board) => board.id)).toEqual(['root']);
    expect(restored.doc.items[0].boardId).toBe('root');
  });
});
