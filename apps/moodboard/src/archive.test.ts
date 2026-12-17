import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { ARCHIVE_FORMAT, MANIFEST_NAME, readArchive, sourcesCsv, writeArchive } from './archive';
import type { MoodDoc } from './model';

const now = '2026-01-01T00:00:00.000Z';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 9, 9, 9, 9, 0x57, 0x45, 0x42, 0x50, 5, 6]);

/** A board with an image, a note with provenance, and a nested board card. */
const doc: MoodDoc = {
  schemaVersion: 2,
  boards: [
    { id: 'root', title: 'Main board', parentId: null },
    { id: 'child', title: 'Lamps', parentId: 'root' },
  ],
  items: [
    { id: 'img-1', type: 'image', boardId: 'root', x: 10, y: 20, w: 300, h: 200, z: 1, content: { originalKey: 'orig-1', thumbKey: 'thumb-1', mime: 'image/png', pixelWidth: 1200, pixelHeight: 800, flipH: true, tags: ['warm'] }, source: { url: 'https://example.com/lamp', author: 'Ada, L.', date: '2026-03-14' }, createdAt: now, updatedAt: now },
    { id: 'note-1', type: 'note', boardId: 'root', x: 340, y: 40, w: 240, h: 140, z: 2, content: { text: 'Brass "warm"\nline two' }, source: { note: '=HYPERLINK("x")' }, createdAt: now, updatedAt: now },
    { id: 'card-1', type: 'board', boardId: 'root', x: 10, y: 260, w: 260, h: 140, z: 3, content: { boardId: 'child' }, createdAt: now, updatedAt: now },
    { id: 'note-2', type: 'note', boardId: 'child', x: 0, y: 0, w: 200, h: 100, z: 4, content: { text: 'Inside' }, createdAt: now, updatedAt: now },
  ],
};

function store(): Map<string, Blob> {
  return new Map([
    ['orig-1', new Blob([PNG_BYTES], { type: 'image/png' })],
    ['thumb-1', new Blob([WEBP_BYTES], { type: 'image/webp' })],
  ]);
}

/** Builds an archive by hand, for tests of refusals. */
function handmade(manifest: unknown, files: Record<string, Uint8Array> = {}): File {
  const bytes = zipSync({ [MANIFEST_NAME]: strToU8(JSON.stringify(manifest)), ...files });
  return new File([bytes], 'hand.zip', { type: 'application/zip' });
}

const goodManifest = (blobs: Record<string, string>, extra: Record<string, unknown> = {}) => ({ format: ARCHIVE_FORMAT, schemaVersion: 1, doc, blobs, ...extra });

describe('moodboard archive', () => {
  it('round-trips the document, positions, sources, nesting and every image byte-for-byte', async () => {
    const blobs = store();
    const archive = await writeArchive(doc, async (key) => blobs.get(key));
    const restored = await readArchive(new File([archive], 'board.zip'));

    expect(restored.doc).toEqual(doc);
    expect(Object.keys(restored.blobs).sort()).toEqual(['orig-1', 'thumb-1']);
    expect(new Uint8Array(await restored.blobs['orig-1'].arrayBuffer())).toEqual(PNG_BYTES);
    expect(restored.blobs['orig-1'].type).toBe('image/png');
    expect(restored.blobs['thumb-1'].type).toBe('image/webp');
  });

  it('refuses to write when an image is missing, so no half archive is made', async () => {
    await expect(writeArchive(doc, async () => undefined)).rejects.toThrow('Image data is missing');
  });

  it('lists sources in a spreadsheet-safe CSV', () => {
    const csv = sourcesCsv(doc);
    const [header, first, second] = csv.trimEnd().split('\r\n');
    expect(header).toBe('item_id,type,board,label,source_url,author,date,source_note,tags');
    // Commas are quoted; a leading "=" is neutralised.
    expect(first).toBe('img-1,image,Main board,Image,https://example.com/lamp,"Ada, L.",2026-03-14,,warm');
    expect(second).toContain(`"Brass ""warm""`);
    expect(second).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('note-2,note,Lamps,Inside');
  });

  it('refuses something that is not a ZIP', async () => {
    await expect(readArchive(new File([new Uint8Array([1, 2, 3, 4])], 'x.zip'))).rejects.toThrow('not a valid moodboard archive');
  });

  it('refuses a ZIP with no manifest', async () => {
    const bytes = zipSync({ 'other.txt': strToU8('hi') });
    await expect(readArchive(new File([bytes], 'x.zip'))).rejects.toThrow('has no manifest');
  });

  it('refuses a manifest of another format or version', async () => {
    await expect(readArchive(handmade({ ...goodManifest({}), format: 'something-else' }))).rejects.toThrow('not a moodboard archive');
    await expect(readArchive(handmade({ ...goodManifest({}), schemaVersion: 9 }))).rejects.toThrow('Unsupported archive version');
  });

  it('only reads files that the manifest names, with safe paths', async () => {
    const manifest = goodManifest({ 'orig-1': '../manifest.json', 'thumb-1': 'thumbs/0.webp' });
    await expect(readArchive(handmade(manifest, { 'thumbs/0.webp': WEBP_BYTES }))).rejects.toThrow('unsupported file path');
  });

  it('refuses an image list that does not match the board', async () => {
    const manifest = goodManifest({ 'orig-1': 'originals/0.png' });
    await expect(readArchive(handmade(manifest, { 'originals/0.png': PNG_BYTES }))).rejects.toThrow('does not match the board');
  });

  it('refuses a manifest that lists a file the archive does not contain', async () => {
    const manifest = goodManifest({ 'orig-1': 'originals/0.png', 'thumb-1': 'thumbs/0.webp' });
    await expect(readArchive(handmade(manifest, { 'originals/0.png': PNG_BYTES }))).rejects.toThrow('missing thumbs/0.webp');
  });

  it('refuses an original whose declared type does not match its item', async () => {
    const manifest = goodManifest({ 'orig-1': 'originals/0.jpg', 'thumb-1': 'thumbs/0.webp' });
    await expect(readArchive(handmade(manifest, { 'originals/0.jpg': PNG_BYTES, 'thumbs/0.webp': WEBP_BYTES }))).rejects.toThrow('does not match its declared type');
  });

  it('refuses an original whose bytes do not carry the signature of its type', async () => {
    const manifest = goodManifest({ 'orig-1': 'originals/0.png', 'thumb-1': 'thumbs/0.webp' });
    // WebP bytes stored under a PNG name: the type matches the item, but the file is not a PNG.
    await expect(readArchive(handmade(manifest, { 'originals/0.png': WEBP_BYTES, 'thumbs/0.webp': WEBP_BYTES }))).rejects.toThrow('is not a valid image/png file');
  });
});
