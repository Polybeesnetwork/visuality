import { referencedBlobKeys, validateMoodDoc, type MoodDoc } from './model';
import { MAX_IMPORT_BYTES } from './images';

/**
 * JSON backup: the document plus every referenced image as a base64 data URL, so one file restores the whole board.
 * Larger than a ZIP would be; ZIP export is planned for M4.
 */
export const BACKUP_FORMAT = 'visuality-moodboard-backup';
export const MAX_BACKUP_CHARS = 200 * 1024 * 1024;
const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/;

/** Backups written by this version carry schemaVersion 2 (the document version). Version 1 backups still restore; their document is migrated. */
export const BACKUP_SCHEMA_VERSION = 2;

export type Backup = { format: typeof BACKUP_FORMAT; schemaVersion: typeof BACKUP_SCHEMA_VERSION; doc: MoodDoc; blobs: Record<string, string> };

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export async function encodeBackup(doc: MoodDoc, read: (key: string) => Promise<Blob | undefined>): Promise<Backup> {
  const blobs: Record<string, string> = {};
  for (const key of referencedBlobKeys(doc)) {
    const blob = await read(key);
    if (!blob) throw new Error('Image data is missing, so no backup was created. Nothing was changed.');
    blobs[key] = `data:${blob.type};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
  }
  return { format: BACKUP_FORMAT, schemaVersion: BACKUP_SCHEMA_VERSION, doc, blobs };
}

/** Parses and validates an untrusted backup. Every image must match its item's declared type and be within size limits. */
export function decodeBackup(text: string): { doc: MoodDoc; blobs: Record<string, Blob> } {
  if (text.length > MAX_BACKUP_CHARS) throw new Error('The backup file is too large');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('The file is not a moodboard backup');
  const backup = parsed as Record<string, unknown>;
  if (backup.format !== BACKUP_FORMAT) throw new Error('The file is not a moodboard backup');
  if (backup.schemaVersion !== 1 && backup.schemaVersion !== BACKUP_SCHEMA_VERSION) throw new Error(`Unsupported backup version: ${String(backup.schemaVersion)}`);
  const doc = validateMoodDoc(backup.doc);
  if (!backup.blobs || typeof backup.blobs !== 'object' || Array.isArray(backup.blobs)) throw new Error('The backup has no image section');
  const dataUrls = backup.blobs as Record<string, unknown>;

  const keys = referencedBlobKeys(doc);
  for (const key of keys) if (typeof dataUrls[key] !== 'string') throw new Error(`The backup is missing image data for ${key}`);
  for (const key of Object.keys(dataUrls)) if (!keys.has(key)) throw new Error('The backup contains image data that no item uses');

  const blobs: Record<string, Blob> = {};
  for (const [key, value] of Object.entries(dataUrls)) {
    const match = DATA_URL.exec(String(value));
    if (!match) throw new Error(`Image data for ${key} is not a supported image`);
    const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
    if (bytes.length > MAX_IMPORT_BYTES) throw new Error('An image in the backup is larger than 25 MB');
    blobs[key] = new Blob([bytes], { type: match[1] });
  }
  for (const item of doc.items) {
    if (item.type === 'image' && item.content.originalKey && blobs[item.content.originalKey].type !== item.content.mime) {
      throw new Error(`Image type for ${item.id} does not match its declared type`);
    }
  }
  return { doc, blobs };
}
