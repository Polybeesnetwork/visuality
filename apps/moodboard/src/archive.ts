import { strFromU8, strToU8, unzip, Zip, ZipDeflate, ZipPassThrough, type Unzipped } from 'fflate';
import { boardById } from './boards';
import { referencedBlobKeys, validateMoodDoc, type MoodDoc, type MoodItem } from './model';
import { MAX_IMPORT_BYTES } from './images';
import { verifyOriginals, type ImageFile } from './backup';

/**
 * ZIP archive: the document, every original image, and every thumbnail as separate files, plus a sources list.
 * The manifest is the only authority on import: files are looked up by the paths it names, never written to disk.
 * Images are stored without compression (they are already compressed), and the archive is written as a stream.
 */
export const ARCHIVE_FORMAT = 'visuality-moodboard-archive';
export const ARCHIVE_SCHEMA_VERSION = 1;
export const MANIFEST_NAME = 'manifest.json';
export const SOURCES_NAME = 'sources.csv';
/** Largest archive accepted. The file is read into memory on import, so this bounds memory use. */
export const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;
/** Largest total of uncompressed image data accepted on import. */
const MAX_UNPACKED_BYTES = 2 * MAX_ARCHIVE_BYTES;

const EXT_BY_MIME: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MIME_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const ENTRY_PATTERN = /^(originals|thumbs)\/\d{1,6}\.(png|jpg|webp|gif)$/;

export type Archive = { doc: MoodDoc; blobs: Record<string, Blob> };

/** One cell of a CSV row. Spreadsheets run leading = + - @ as formulas, so those cells are prefixed; quotes and line breaks are escaped. */
function csvCell(value: unknown): string {
  let text = value === undefined || value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The sources list: one row per item, with its board, label, and provenance. Informational; import reads the manifest. */
export function sourcesCsv(doc: MoodDoc): string {
  const header = ['item_id', 'type', 'board', 'label', 'source_url', 'author', 'date', 'source_note', 'tags'];
  const label = (item: MoodItem): string => {
    if (item.type === 'note') return item.content.text ?? '';
    if (item.type === 'board') return boardById(doc, item.content.boardId ?? '')?.title ?? '';
    return 'Image';
  };
  const rows = doc.items.map((item) => [
    item.id,
    item.type,
    boardById(doc, item.boardId)?.title ?? '',
    label(item),
    item.source?.url ?? '',
    item.source?.author ?? '',
    item.source?.date ?? '',
    item.source?.note ?? '',
    (item.content.tags ?? []).join('; '),
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Writes the archive as a stream of chunks, one image at a time, so large boards need not be held in memory twice. */
export async function writeArchive(doc: MoodDoc, read: (key: string) => Promise<Blob | undefined>): Promise<Blob> {
  const parts: BlobPart[] = [];
  let streamError: Error | undefined;
  const zip = new Zip((error, chunk) => {
    if (error) streamError = error;
    else parts.push(chunk as Uint8Array<ArrayBuffer>);
  });

  const originals = new Set(doc.items.filter((item) => item.type === 'image' && item.content.originalKey).map((item) => item.content.originalKey as string));
  const paths: Record<string, string> = {};
  const counts = { originals: 0, thumbs: 0 };
  for (const key of [...referencedBlobKeys(doc)].sort()) {
    const blob = await read(key);
    if (!blob) throw new Error('Image data is missing, so no archive was created. Nothing was changed.');
    const ext = EXT_BY_MIME[blob.type];
    if (!ext) throw new Error(`Image type ${blob.type} cannot be archived`);
    const folder = originals.has(key) ? 'originals' : 'thumbs';
    const path = `${folder}/${counts[folder]}.${ext}`;
    counts[folder] += 1;
    paths[key] = path;
    const file = new ZipPassThrough(path);
    zip.add(file);
    file.push(new Uint8Array(await blob.arrayBuffer()), true);
  }

  const sources = new ZipDeflate(SOURCES_NAME, { level: 6 });
  zip.add(sources);
  sources.push(strToU8(sourcesCsv(doc)), true);

  const manifest = { format: ARCHIVE_FORMAT, schemaVersion: ARCHIVE_SCHEMA_VERSION, doc, blobs: paths };
  const manifestFile = new ZipDeflate(MANIFEST_NAME, { level: 6 });
  zip.add(manifestFile);
  manifestFile.push(strToU8(JSON.stringify(manifest)), true);
  zip.end();

  if (streamError) throw streamError;
  return new Blob(parts, { type: 'application/zip' });
}

function unzipBytes(bytes: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    let unpacked = 0;
    let oversized = false;
    unzip(
      bytes,
      {
        filter(info) {
          if (info.name !== MANIFEST_NAME && !ENTRY_PATTERN.test(info.name)) return false;
          unpacked += info.originalSize;
          if (info.name !== MANIFEST_NAME && info.originalSize > MAX_IMPORT_BYTES) oversized = true;
          if (unpacked > MAX_UNPACKED_BYTES) oversized = true;
          return !oversized;
        },
      },
      (error, data) => {
        if (oversized) reject(new Error('An image in the archive is too large, or the archive unpacks to more than 2 GB'));
        else if (error) reject(new Error('The file is not a valid moodboard archive'));
        else resolve(data);
      },
    );
  });
}

/** Reads and validates an untrusted archive. Nothing is written to disk; every image is checked against its item. */
export async function readArchive(file: File): Promise<Archive> {
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error('The archive is too large');
  const entries = await unzipBytes(new Uint8Array(await file.arrayBuffer()));

  const manifestBytes = entries[MANIFEST_NAME];
  if (!manifestBytes) throw new Error('The archive has no manifest, so it is not a moodboard archive');
  let manifest: unknown;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new Error('The archive manifest is not valid JSON');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('The archive manifest is invalid');
  const record = manifest as Record<string, unknown>;
  if (record.format !== ARCHIVE_FORMAT) throw new Error('The file is not a moodboard archive');
  if (record.schemaVersion !== ARCHIVE_SCHEMA_VERSION) throw new Error(`Unsupported archive version: ${String(record.schemaVersion)}`);

  const doc = validateMoodDoc(record.doc);
  if (!record.blobs || typeof record.blobs !== 'object' || Array.isArray(record.blobs)) throw new Error('The archive has no image list');
  const declared = record.blobs as Record<string, unknown>;
  const keys = referencedBlobKeys(doc);
  const declaredKeys = Object.keys(declared);
  if (declaredKeys.length !== keys.size || declaredKeys.some((key) => !keys.has(key))) {
    throw new Error('The archive image list does not match the board');
  }

  const files: Record<string, ImageFile> = {};
  for (const key of declaredKeys) {
    const path = declared[key];
    const match = typeof path === 'string' ? ENTRY_PATTERN.exec(path) : null;
    if (!match) throw new Error(`The archive lists an unsupported file path for ${key}`);
    const bytes = entries[path as string];
    if (!bytes) throw new Error(`The archive is missing ${path as string}`);
    files[key] = { type: MIME_BY_EXT[match[2]], bytes: bytes as Uint8Array<ArrayBuffer> };
  }
  verifyOriginals(doc, files);

  const blobs: Record<string, Blob> = {};
  for (const [key, entry] of Object.entries(files)) blobs[key] = new Blob([entry.bytes], { type: entry.type });
  return { doc, blobs };
}
