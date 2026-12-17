import { itemsOnBoard, boardById } from './boards';
import { NO_CROP, type MoodDoc, type MoodItem } from './model';

/** Longest side of an exported PNG, in pixels. Larger boards are scaled down to fit; the export says so. */
export const MAX_EXPORT_EDGE = 4096;
const PADDING = 24;
const NOTE_COLOR = '#ffe7a3';
const CARD_COLOR = '#eef0ea';

export type ExportResult = { blob: Blob; scale: number };

/** Draws `text` wrapped to `width` and returns the lines that fit `height`. */
function wrapLines(context: CanvasRenderingContext2D, text: string, width: number, height: number, lineHeight: number): string[] {
  const lines: string[] = [];
  const maxLines = Math.max(1, Math.floor(height / lineHeight));
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (context.measureText(candidate).width <= width) {
        line = candidate;
      } else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines.slice(0, maxLines);
}

/**
 * Draws one board to a PNG from the stored originals. Each image is decoded, drawn with its crop, flip and
 * grayscale, and released before the next, so memory stays near one full-resolution image at a time.
 * Missing originals fall back to the thumbnail; if neither exists the export fails rather than leaving a gap.
 */
export async function renderBoardPng(doc: MoodDoc, boardId: string, read: (key: string) => Promise<Blob | undefined>): Promise<ExportResult> {
  const items = itemsOnBoard(doc, boardId).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  if (items.length === 0) throw new Error('This board has nothing to export');

  const left = Math.min(...items.map((item) => item.x)) - PADDING;
  const top = Math.min(...items.map((item) => item.y)) - PADDING;
  const right = Math.max(...items.map((item) => item.x + item.w)) + PADDING;
  const bottom = Math.max(...items.map((item) => item.y + item.h)) + PADDING;
  const worldWidth = right - left;
  const worldHeight = bottom - top;
  const scale = Math.min(1, MAX_EXPORT_EDGE / Math.max(worldWidth, worldHeight));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(worldWidth * scale));
  canvas.height = Math.max(1, Math.round(worldHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw the export');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.translate(-left, -top);

  for (const item of items) {
    await drawItem(context, doc, item, read);
  }
  context.setTransform(1, 0, 0, 1, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The export could not be created. Try a smaller board.');
  return { blob, scale };
}

async function drawItem(context: CanvasRenderingContext2D, doc: MoodDoc, item: MoodItem, read: (key: string) => Promise<Blob | undefined>): Promise<void> {
  if (item.type === 'note') {
    context.fillStyle = item.content.color ?? NOTE_COLOR;
    context.strokeStyle = '#d8d4b8';
    context.beginPath();
    context.roundRect(item.x, item.y, item.w, item.h, 9);
    context.fill();
    context.stroke();
    context.fillStyle = '#2d2d29';
    context.font = '15px Arial, sans-serif';
    context.textBaseline = 'top';
    const lines = wrapLines(context, item.content.text ?? '', item.w - 24, item.h - 24, 20);
    lines.forEach((line, index) => context.fillText(line, item.x + 12, item.y + 12 + index * 20));
    return;
  }

  if (item.type === 'board') {
    const title = boardById(doc, item.content.boardId ?? '')?.title ?? 'Board';
    context.fillStyle = CARD_COLOR;
    context.strokeStyle = '#9da39a';
    context.beginPath();
    context.roundRect(item.x, item.y, item.w, item.h, 12);
    context.fill();
    context.stroke();
    context.fillStyle = '#2d2d29';
    context.font = 'bold 18px Arial, sans-serif';
    context.textBaseline = 'middle';
    const [line] = wrapLines(context, title, item.w - 32, item.h - 32, 24);
    context.fillText(line ?? 'Board', item.x + 16, item.y + item.h / 2);
    return;
  }

  const key = item.content.originalKey;
  const blob = (key && (await read(key))) || (item.content.thumbKey ? await read(item.content.thumbKey) : undefined);
  if (!blob) throw new Error(`Image data is missing for ${item.id}. Nothing was exported.`);
  const bitmap = await createImageBitmap(blob);
  try {
    const crop = item.content.crop ?? NO_CROP;
    const sx = bitmap.width * crop.left;
    const sy = bitmap.height * crop.top;
    const sw = bitmap.width * (1 - crop.left - crop.right);
    const sh = bitmap.height * (1 - crop.top - crop.bottom);
    context.save();
    context.translate(item.x + (item.content.flipH ? item.w : 0), item.y + (item.content.flipV ? item.h : 0));
    context.scale(item.content.flipH ? -1 : 1, item.content.flipV ? -1 : 1);
    context.filter = item.content.grayscale ? 'grayscale(1)' : 'none';
    context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, item.w, item.h);
    context.restore();
  } finally {
    bitmap.close();
  }
}
