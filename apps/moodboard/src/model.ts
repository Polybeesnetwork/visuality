/** Moodboard document model (schemaVersion 1). Binary data lives in IndexedDB blob stores, never in this JSON. */
export const SCHEMA_VERSION = 1 as const;

export type ItemType = 'image' | 'note';

/** Provenance kept per item. Text fields are plain text; `url` is only rendered as a link when it is http(s). */
export type Source = { url?: string; author?: string; date?: string; note?: string };

/** Fractions of the image trimmed from each edge (0 to 0.9). The visible part is what remains. */
export type Crop = { left: number; top: number; right: number; bottom: number };

export type ItemContent = {
  text?: string;
  color?: string;
  originalKey?: string;
  thumbKey?: string;
  mime?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  crop?: Crop;
};

export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };
const MAX_CROP_EDGE = 0.9;

export type MoodItem = {
  id: string;
  type: ItemType;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  content: ItemContent;
  source?: Source;
  createdAt: string;
  updatedAt: string;
};

export type MoodDoc = { schemaVersion: 1; items: MoodItem[] };

export const MAX_ITEMS = 5_000;
const MAX_COORD = 1_000_000;
const MAX_SIZE = 20_000;
const MAX_TEXT = 10_000;
const MAX_KEY = 128;
const MAX_URL = 2_048;
const MAX_SOURCE_FIELD = 2_000;
const MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export const emptyDoc = (): MoodDoc => ({ schemaVersion: SCHEMA_VERSION, items: [] });

export function validateCrop(raw: unknown, label: string): Crop {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${label} has an invalid crop`);
  const crop = raw as Record<string, unknown>;
  for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
    if (!finite(crop[edge]) || crop[edge] < 0 || crop[edge] > MAX_CROP_EDGE) throw new Error(`${label} has an invalid crop ${edge}`);
  }
  const c = crop as unknown as Crop;
  if (c.left + c.right >= 0.95 || c.top + c.bottom >= 0.95) throw new Error(`${label} crops away the whole image`);
  return { left: c.left, top: c.top, right: c.right, bottom: c.bottom };
}

/** True only for absolute http(s) URLs. Anything else (javascript:, data:, relative) is displayed as text. */
export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;

function validateSource(raw: unknown, index: number): Source | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`Item ${index + 1} has an invalid source`);
  const source = raw as Record<string, unknown>;
  const out: Source = {};
  if (source.url !== undefined) {
    if (!isText(source.url, MAX_URL)) throw new Error(`Item ${index + 1} has an invalid source URL`);
    out.url = source.url;
  }
  for (const key of ['author', 'date', 'note'] as const) {
    if (source[key] !== undefined) {
      if (!isText(source[key], MAX_SOURCE_FIELD)) throw new Error(`Item ${index + 1} has an invalid source ${key}`);
      out[key] = source[key] as string;
    }
  }
  return out;
}

/** Validates an untrusted document (from storage or an import). Throws with a readable message on anything unsafe. */
export function validateMoodDoc(value: unknown): MoodDoc {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Board must be a JSON object');
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== SCHEMA_VERSION) throw new Error(`Unsupported schema version: ${String(candidate.schemaVersion)}`);
  if (!Array.isArray(candidate.items)) throw new Error('Board items must be an array');
  if (candidate.items.length > MAX_ITEMS) throw new Error(`Board exceeds the ${MAX_ITEMS.toLocaleString()} item limit`);

  const ids = new Set<string>();
  const items = candidate.items.map((raw, index): MoodItem => {
    const label = `Item ${index + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${label} is invalid`);
    const item = raw as Record<string, unknown>;
    if (!isText(item.id, 256) || item.id.length === 0 || ids.has(item.id)) throw new Error(`${label} has a missing or duplicate ID`);
    ids.add(item.id);
    if (item.type !== 'image' && item.type !== 'note') throw new Error(`${label} has an unsupported type`);
    for (const key of ['x', 'y', 'z'] as const) {
      if (!finite(item[key]) || Math.abs(item[key]) > MAX_COORD) throw new Error(`${label} has an unsafe ${key}`);
    }
    for (const key of ['w', 'h'] as const) {
      if (!finite(item[key]) || item[key] <= 0 || item[key] > MAX_SIZE) throw new Error(`${label} has an unsafe ${key}`);
    }
    if (!item.content || typeof item.content !== 'object' || Array.isArray(item.content)) throw new Error(`${label} has invalid content`);
    const content = item.content as Record<string, unknown>;
    const out: ItemContent = {};
    if (content.text !== undefined) {
      if (!isText(content.text, MAX_TEXT)) throw new Error(`${label} has invalid text`);
      out.text = content.text;
    }
    if (content.color !== undefined) {
      if (typeof content.color !== 'string' || !/^#[\da-f]{3,8}$/i.test(content.color)) throw new Error(`${label} has an invalid color`);
      out.color = content.color;
    }
    if (item.type === 'image') {
      if (!isText(content.originalKey, MAX_KEY) || !content.originalKey) throw new Error(`${label} is missing its original image`);
      if (!isText(content.thumbKey, MAX_KEY) || !content.thumbKey) throw new Error(`${label} is missing its thumbnail`);
      if (typeof content.mime !== 'string' || !MIME_TYPES.has(content.mime)) throw new Error(`${label} has an unsupported image type`);
      if (!finite(content.pixelWidth) || !finite(content.pixelHeight) || content.pixelWidth <= 0 || content.pixelHeight <= 0) throw new Error(`${label} has invalid pixel size`);
      out.originalKey = content.originalKey;
      out.thumbKey = content.thumbKey;
      out.mime = content.mime;
      out.pixelWidth = content.pixelWidth;
      out.pixelHeight = content.pixelHeight;
      if (content.crop !== undefined) out.crop = validateCrop(content.crop, label);
    } else if (content.crop !== undefined) {
      throw new Error(`${label} is a note and cannot be cropped`);
    }
    if (!isText(item.createdAt, 64) || !isText(item.updatedAt, 64)) throw new Error(`${label} has invalid timestamps`);
    const result: MoodItem = {
      id: item.id,
      type: item.type,
      x: item.x as number,
      y: item.y as number,
      w: item.w as number,
      h: item.h as number,
      z: item.z as number,
      content: out,
      createdAt: item.createdAt as string,
      updatedAt: item.updatedAt as string,
    };
    const source = validateSource(item.source, index);
    if (source) result.source = source;
    return result;
  });
  return { schemaVersion: SCHEMA_VERSION, items };
}

/** Every IndexedDB blob key the document references. Blobs outside this set are orphans. */
export function referencedBlobKeys(doc: MoodDoc): Set<string> {
  const keys = new Set<string>();
  for (const item of doc.items) {
    if (item.content.originalKey) keys.add(item.content.originalKey);
    if (item.content.thumbKey) keys.add(item.content.thumbKey);
  }
  return keys;
}
