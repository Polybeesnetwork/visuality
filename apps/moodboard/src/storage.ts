import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { emptyDoc, referencedBlobKeys, validateMoodDoc, type MoodDoc } from './model';

/** IndexedDB holds the JSON document and the image blobs. One transaction covers both, so a save is all-or-nothing. */
interface MoodboardDB extends DBSchema {
  doc: { key: string; value: unknown };
  blobs: { key: string; value: Blob };
}

const DB_NAME = 'visuality-moodboard';
const DOC_KEY = 'current';
let dbPromise: Promise<IDBPDatabase<MoodboardDB>> | null = null;

function database(): Promise<IDBPDatabase<MoodboardDB>> {
  dbPromise ??= openDB<MoodboardDB>(DB_NAME, 1, {
    upgrade(db) {
      db.createObjectStore('doc');
      db.createObjectStore('blobs');
    },
  });
  return dbPromise;
}

export class StorageFullError extends Error {
  constructor() {
    super('Device storage is full. Nothing was changed. Free some space or export a ZIP backup, then try again.');
    this.name = 'StorageFullError';
  }
}

/** Maps browser storage failures to messages a person can act on. */
export function toStorageError(error: unknown): Error {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : '';
  if (name === 'QuotaExceededError') return new StorageFullError();
  return error instanceof Error ? error : new Error('Saving failed; the board was not changed.');
}

export async function loadDoc(): Promise<MoodDoc> {
  const raw = await (await database()).get('doc', DOC_KEY);
  return raw === undefined ? emptyDoc() : validateMoodDoc(raw);
}

export async function getBlob(key: string): Promise<Blob | undefined> {
  return (await database()).get('blobs', key);
}

/** Writes the document, new blobs and blob removals in one transaction. Any failure leaves storage unchanged. */
export async function commit(doc: MoodDoc, blobs: Record<string, Blob>, removedKeys: string[]): Promise<void> {
  const db = await database();
  const tx = db.transaction(['doc', 'blobs'], 'readwrite');
  try {
    tx.objectStore('doc').put(structuredClone(doc), DOC_KEY);
    for (const [key, blob] of Object.entries(blobs)) tx.objectStore('blobs').put(blob, key);
    for (const key of removedKeys) tx.objectStore('blobs').delete(key);
    await tx.done;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // The transaction has already finished; nothing else to undo.
    }
    throw toStorageError(error);
  }
}

/**
 * Deleting an item keeps its blobs so that undo can restore it; this removes blobs that no document references.
 * It runs only at load, when there is no undo history to keep consistent.
 */
export async function removeOrphanBlobs(doc: MoodDoc): Promise<number> {
  const db = await database();
  const referenced = referencedBlobKeys(doc);
  const orphans = (await db.getAllKeys('blobs')).map(String).filter((key) => !referenced.has(key));
  if (orphans.length === 0) return 0;
  const tx = db.transaction('blobs', 'readwrite');
  for (const key of orphans) void tx.store.delete(key);
  await tx.done;
  return orphans.length;
}

/** Asks the browser to keep this origin's data under storage pressure. Returns whether it was granted. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
