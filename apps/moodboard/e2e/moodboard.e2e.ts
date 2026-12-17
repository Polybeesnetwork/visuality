import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';

// Fixtures: a 1x1 PNG (exercises real decode, thumbnail and IndexedDB storage) and an SVG that must be refused.
const PNG = new URL('./fixtures/reference.png', import.meta.url).pathname;
const SVG = new URL('./fixtures/vector.svg', import.meta.url).pathname;
const NOT_A_BACKUP = new URL('./fixtures/not-a-backup.json', import.meta.url).pathname;

type Stored = { x: number; y: number; w: number; h: number; content: { crop?: { left: number; top: number; right: number; bottom: number } } };

/** Reads the first saved item straight from IndexedDB, so tests check what is stored rather than what is drawn. */
function readFirstItem(page: Page): Promise<Stored | null> {
  return page.evaluate(() => new Promise<Stored | null>((resolve, reject) => {
    const request = indexedDB.open('visuality-moodboard');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const read = request.result.transaction('doc').objectStore('doc').get('current');
      read.onsuccess = () => {
        request.result.close();
        resolve((read.result?.items?.[0] as Stored | undefined) ?? null);
      };
      read.onerror = () => reject(read.error);
    };
  }));
}

test.describe('moodboard browser tests', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

  test('adds an image, keeps it after reload, and shows the saved count', async ({ page }) => {
    await page.locator('input[aria-label="Choose images"]').setInputFiles(PNG);
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });

  test('drags a note and keeps its new position after reload', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(() => readFirstItem(page)).not.toBeNull();
    const before = (await readFirstItem(page))!;

    const board = await page.locator('.board').boundingBox();
    if (!board) throw new Error('Board not visible');
    const start = { x: board.x + before.x + 60, y: board.y + before.y + 40 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 80, start.y + 30, { steps: 8 });
    await page.mouse.move(start.x + 150, start.y + 60, { steps: 8 });
    await page.mouse.up();

    await expect.poll(async () => (await readFirstItem(page))!.x).toBeGreaterThan(before.x + 100);
    const moved = (await readFirstItem(page))!;
    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(async () => (await readFirstItem(page))!.x).toBe(moved.x);
    expect((await readFirstItem(page))!.y).toBe(moved.y);
  });

  test('resizes a selected note with its corner handle', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect.poll(() => readFirstItem(page)).not.toBeNull();
    const before = (await readFirstItem(page))!;

    const board = await page.locator('.board').boundingBox();
    if (!board) throw new Error('Board not visible');
    // Select the note first, then drag its bottom-right handle outward.
    await page.mouse.click(board.x + before.x + 60, board.y + before.y + 40);
    const corner = { x: board.x + before.x + before.w, y: board.y + before.y + before.h };
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    await page.mouse.move(corner.x + 40, corner.y + 30, { steps: 8 });
    await page.mouse.move(corner.x + 70, corner.y + 50, { steps: 8 });
    await page.mouse.up();

    await expect.poll(async () => (await readFirstItem(page))!.w).toBeGreaterThan(before.w + 30);
    expect((await readFirstItem(page))!.h).toBeGreaterThan(before.h + 20);
  });

  test('undoes and redoes an added note with buttons and the keyboard', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('status')).toContainText('0 items · saved on this device');
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.locator('.board').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('status')).toContainText('0 items · saved on this device');
    await page.keyboard.press('Control+Shift+z');
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });

  test('crops a selected image from the crop panel and keeps the crop after reload', async ({ page }) => {
    await page.locator('input[aria-label="Choose images"]').setInputFiles(PNG);
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(() => readFirstItem(page)).not.toBeNull();
    const before = (await readFirstItem(page))!;

    const board = await page.locator('.board').boundingBox();
    if (!board) throw new Error('Board not visible');
    await page.mouse.click(board.x + before.x + before.w / 2, board.y + before.y + before.h / 2);
    const panel = page.getByRole('complementary', { name: 'Crop image' });
    await expect(panel).toBeVisible();

    await panel.getByLabel('Crop left percent').fill('20');
    await panel.getByLabel('Crop left percent').press('Enter');
    await expect.poll(async () => (await readFirstItem(page))!.content.crop?.left).toBe(0.2);
    const cropped = (await readFirstItem(page))!;
    expect(cropped.w).toBeLessThan(before.w * 0.85);
    expect(cropped.w).toBeGreaterThan(before.w * 0.75);

    await page.reload();
    await expect.poll(async () => (await readFirstItem(page))!.content.crop?.left).toBe(0.2);
  });

  test('exports a JSON backup and restores it, replacing the current board', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON backup' }).click();
    const backupPath = testInfo.outputPath('moodboard-backup.json');
    await (await downloadPromise).saveAs(backupPath);

    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');

    await page.locator('input[aria-label="Choose JSON backup"]').setInputFiles(backupPath);
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });

  test('refuses a backup that is not a moodboard file, and changes nothing', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.locator('input[aria-label="Choose JSON backup"]').setInputFiles(NOT_A_BACKUP);
    await expect(page.getByRole('alert')).toContainText('not a moodboard backup');
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });

  test('adds a note from the toolbar and rejects unsupported files', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.locator('input[aria-label="Choose images"]').setInputFiles(SVG);
    await expect(page.getByRole('alert')).toContainText('Only PNG, JPEG, WebP and GIF images can be added');
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });
});

test.describe('moodboard touch gestures', () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

test('pinch-zooms the board with two touch points', async ({ page }) => {
  const board = page.locator('.board');
  const box = await board.boundingBox();
  if (!box) throw new Error('Board not visible');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await expect(board).toHaveAttribute('data-zoom', '1.00');

  type TouchType = 'touchStart' | 'touchMove' | 'touchEnd';
  const touch = (type: TouchType, points: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((point, id) => ({ ...point, id })) });
  await touch('touchStart', [{ x: cx - 40, y: cy }, { x: cx + 40, y: cy }]);
  await touch('touchMove', [{ x: cx - 60, y: cy }, { x: cx + 60, y: cy }]);
  await touch('touchMove', [{ x: cx - 80, y: cy }, { x: cx + 80, y: cy }]);
  await touch('touchEnd', []);

  await expect.poll(async () => Number(await board.getAttribute('data-zoom'))).toBeGreaterThan(1.5);
});
});

const LARGE_COUNT = 200;

/** Adds `count` synthetic 4000 x 3000 JPEGs by drawing them in the page, so no large binary fixtures are committed. */
async function addLargeImages(page: Page, count: number): Promise<void> {
  await page.evaluate(async (total) => {
    const canvas = document.createElement('canvas');
    canvas.width = 4000;
    canvas.height = 3000;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    const transfer = new DataTransfer();
    for (let i = 0; i < total; i += 1) {
      const gradient = context.createLinearGradient(0, 0, 4000, 3000);
      gradient.addColorStop(0, `hsl(${(i * 37) % 360} 70% 55%)`);
      gradient.addColorStop(1, `hsl(${(i * 37 + 140) % 360} 60% 30%)`);
      context.fillStyle = gradient;
      context.fillRect(0, 0, 4000, 3000);
      for (let k = 0; k < 24; k += 1) {
        context.beginPath();
        context.arc((k * 971 + i * 53) % 4000, (k * 613 + i * 29) % 3000, 150 + ((k * 17) % 300), 0, Math.PI * 2);
        context.fillStyle = `rgba(255,255,255,${0.04 + (k % 5) * 0.02})`;
        context.fill();
      }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.8));
      transfer.items.add(new File([blob], `reference-${i}.jpg`, { type: 'image/jpeg' }));
    }
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Choose images"]');
    if (!input) throw new Error('No file input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, count);
  await expect(page.getByRole('status')).toContainText(`${count} items · saved on this device`, { timeout: 300_000 });
}

/**
 * Test setup only: the app places new images on a diagonal, which never puts all of them on screen at once.
 * This moves the stored items into a 20 x 10 grid centred on the zoom pivot (the board point at the middle of the screen), so the worst case, all 200 on screen at the minimum zoom, can be measured.
 */
async function arrangeGrid(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('visuality-moodboard');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('doc', 'readwrite');
      const store = tx.objectStore('doc');
      const read = store.get('current');
      read.onsuccess = () => {
        const doc = read.result as { items: Array<Record<string, unknown>> };
        doc.items = doc.items.map((item, i) => ({ ...item, x: -1760 + (i % 20) * 240, y: -868 + Math.floor(i / 20) * 240, w: 240, h: 180 }));
        store.put(doc, 'current');
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();
  await expect(page.getByRole('status')).toContainText(`${LARGE_COUNT} items · saved on this device`);
}

test.describe('moodboard large board', () => {
  test.setTimeout(420_000);

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

  test('draws only visible items, loads originals only when zoomed, and releases them', async ({ page }) => {
    await addLargeImages(page, LARGE_COUNT);
    await arrangeGrid(page);

    const board = page.locator('.board');
    await expect(board).toHaveAttribute('data-total-items', String(LARGE_COUNT));
    const drawn = Number(await board.getAttribute('data-drawn-items'));
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(LARGE_COUNT);

    // At the default zoom the thumbnails are sharp enough, so no originals are decoded.
    await expect(page.locator('body')).toHaveAttribute('data-originals-loaded', '0');

    // Zoom in to the maximum (2.5x): a 240-unit item then shows 600 device px, more than the 512 px thumbnail, so originals are needed.
    for (let i = 0; i < 5; i += 1) await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('body')).not.toHaveAttribute('data-originals-loaded', '0', { timeout: 30_000 });
    const loaded = Number(await page.locator('body').getAttribute('data-originals-loaded'));
    expect(loaded).toBeGreaterThan(0);
    expect(loaded).toBeLessThanOrEqual(6);
    expect(loaded).toBeLessThanOrEqual(Number(await board.getAttribute('data-drawn-items')));

    // Back to the default zoom: the originals are released.
    await page.getByRole('button', { name: 'Reset view' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-originals-loaded', '0', { timeout: 30_000 });
  });

  test('measures frame times while panning a 200-image board', async ({ page }) => {
    await addLargeImages(page, LARGE_COUNT);
    await arrangeGrid(page);
    const board = page.locator('.board');
    const box = await board.boundingBox();
    if (!box) throw new Error('Board not visible');

    // Records the gap between animation frames during a pan. Reports median FPS, 95th-percentile frame time and the worst frame.
    const pan = async (zoomClicks: number) => {
      for (let i = 0; i < zoomClicks; i += 1) await page.getByRole('button', { name: 'Zoom out' }).click();
      const measure = page.evaluate(() => new Promise<number[]>((resolve) => {
        const gaps: number[] = [];
        let last = performance.now();
        const start = last;
        const tick = (now: number) => {
          gaps.push(now - last);
          last = now;
          if (now - start < 3000) requestAnimationFrame(tick);
          else resolve(gaps.slice(1));
        };
        requestAnimationFrame(tick);
      }));
      // Start in the empty corner of the board, so the drag pans instead of moving an item.
      const from = { x: box.x + 5, y: box.y + 5 };
      const drive = async () => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 300, from.y + 150, { steps: 90 });
        await page.mouse.up();
      };
      const drawnBefore = await board.getAttribute('data-drawn-items');
      const [gaps] = await Promise.all([measure, drive()]);
      const sorted = [...gaps].sort((a, b) => a - b);
      const result = {
        fps: 1000 / sorted[Math.floor(sorted.length / 2)],
        p95: sorted[Math.floor(sorted.length * 0.95)],
        worst: sorted[sorted.length - 1],
        drawn: drawnBefore,
        zoom: await board.getAttribute('data-zoom'),
      };
      await page.getByRole('button', { name: 'Reset view' }).click();
      return result;
    };

    const atDefault = await pan(0);
    // Seven clicks reach the 0.25 minimum, where the whole grid is on screen.
    const zoomedOut = await pan(7);
    expect(zoomedOut.drawn).toBe(String(LARGE_COUNT));
    expect(zoomedOut.zoom).toBe('0.25');
    const describe = (label: string, r: Awaited<ReturnType<typeof pan>>) =>
      `${label}: median ${r.fps.toFixed(1)} FPS, p95 frame ${r.p95.toFixed(1)} ms, worst ${r.worst.toFixed(1)} ms, ${r.drawn} of ${LARGE_COUNT} drawn, zoom ${r.zoom}`;
    test.info().annotations.push({ type: 'frame-times', description: `${describe('default zoom', atDefault)}; ${describe('zoomed out to minimum', zoomedOut)}. Headless Chromium on this sandbox, not target hardware.` });
    expect(atDefault.p95).toBeLessThan(1000);
    expect(zoomedOut.p95).toBeLessThan(1000);
  });
});

test.describe('moodboard storage full', () => {
  test('a full device shows a clear error and loses nothing', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(() => readFirstItem(page)).not.toBeNull();
    const before = await readFirstItem(page);

    // Make the next write fail the way a full disk does.
    await page.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function quotaPut(this: IDBObjectStore) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });
    await page.getByRole('button', { name: 'Add note' }).click();

    await expect(page.getByRole('alert')).toContainText('Device storage is full. Nothing was changed.');
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(() => readFirstItem(page)).toEqual(before);
  });
});

test.describe('moodboard keyboard moving', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

  test('arrow keys move the selected note, Shift for larger steps, and a run undoes as one step', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect.poll(() => readFirstItem(page)).not.toBeNull();
    const before = (await readFirstItem(page))!;

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await readFirstItem(page))!.x).toBe(before.x + 2);
    expect((await readFirstItem(page))!.y).toBe(before.y + 1);

    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(async () => (await readFirstItem(page))!.x).toBe(before.x - 8);

    // The run of nudges above is one undo step: undo returns to the position before the first nudge.
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await readFirstItem(page))!.x).toBe(before.x);
    expect((await readFirstItem(page))!.y).toBe(before.y);
  });

  test('Tab on the board cycles through items and pans to bring one into view', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect.poll(() => readFirstItem(page)).not.toBeNull();
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');

    const board = page.locator('.board');
    await board.focus();
    await page.keyboard.press('Tab');
    const first = await board.getAttribute('data-selected');
    await page.keyboard.press('Tab');
    const second = await board.getAttribute('data-selected');
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    await page.keyboard.press('Tab');
    await expect(board).toHaveAttribute('data-selected', first!);
    await page.keyboard.press('Shift+Tab');
    await expect(board).toHaveAttribute('data-selected', second!);

    // Move the first note far to the right, off screen. Shift+ArrowRight x100 is 1000 units; a run is one undo step.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(board).toHaveAttribute('data-selected', first!);
    for (let i = 0; i < 100; i += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => (await readFirstItem(page))!.x).toBeGreaterThan(1000);
    const moved = (await readFirstItem(page))!;
    await page.getByRole('button', { name: 'Reset view' }).click();
    await expect(board).toHaveAttribute('data-view', '0,0');

    // Tab to it from the board: the view pans so the note's centre is on screen again.
    await page.keyboard.press('Escape');
    await board.focus();
    await page.keyboard.press('Tab');
    await expect(board).toHaveAttribute('data-selected', first!);
    await expect(board).not.toHaveAttribute('data-view', '0,0');
    const [panX, panY] = (await board.getAttribute('data-view'))!.split(',').map(Number);
    const box = (await board.boundingBox())!;
    const centreX = panX + (moved.x + moved.w / 2);
    const centreY = panY + (moved.y + moved.h / 2);
    expect(centreX).toBeGreaterThan(0);
    expect(centreX).toBeLessThan(box.width);
    expect(centreY).toBeGreaterThan(0);
    expect(centreY).toBeLessThan(box.height);
  });
});

test.describe('moodboard theme', () => {
  test('switches between light and dark and reports the choice to assistive technology', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
    const dark = page.getByRole('button', { name: 'Dark theme' });
    await dark.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(dark).toHaveAttribute('aria-pressed', 'true');
    await dark.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(dark).toHaveAttribute('aria-pressed', 'false');
  });
});

type StoredItem = { id: string; type: string; x: number; y: number; w: number; h: number; boardId: string; source?: { url?: string; author?: string; date?: string; note?: string }; content: { tags?: string[]; boardId?: string; flipH?: boolean; flipV?: boolean; grayscale?: boolean; palette?: string[] } };

/** Reads one stored item straight from IndexedDB, so tests check what is saved rather than what is drawn. */
function readStoredItem(page: Page, index = 0): Promise<StoredItem | null> {
  return page.evaluate((position) => new Promise<StoredItem | null>((resolve, reject) => {
    const request = indexedDB.open('visuality-moodboard');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const read = request.result.transaction('doc').objectStore('doc').get('current');
      read.onsuccess = () => {
        request.result.close();
        resolve((read.result?.items?.[position] as StoredItem | undefined) ?? null);
      };
      read.onerror = () => reject(read.error);
    };
  }), index);
}

/** Clicks the middle of a stored item on the board. Works at the default view, which is where these tests start. */
async function clickStoredItem(page: Page, item: StoredItem): Promise<void> {
  const box = await page.locator('.board').boundingBox();
  if (!box) throw new Error('Board not visible');
  await page.mouse.click(box.x + item.x + 20, box.y + item.y + 20);
}

test.describe('moodboard provenance', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });

  test('saves source fields and tags, and shows a link only for http(s) URLs', async ({ page }) => {
    await page.getByLabel('Source URL').fill('javascript:alert(1)');
    await page.getByLabel('Author').fill('Ada Lovelace');
    await page.getByLabel('Date').fill('2026-03-14');
    await page.getByLabel('Note', { exact: true }).fill('Lantern colours');
    await page.getByLabel('Tags').fill('palette, spring, palette');
    await page.getByRole('button', { name: 'Save details' }).click();

    await expect.poll(async () => (await readStoredItem(page))?.source?.author).toBe('Ada Lovelace');
    const stored = (await readStoredItem(page))!;
    expect(stored.source).toEqual({ url: 'javascript:alert(1)', author: 'Ada Lovelace', date: '2026-03-14', note: 'Lantern colours' });
    expect(stored.content.tags).toEqual(['palette', 'spring']);
    // A script URL is shown as text and is never a link.
    await expect(page.getByText('Not a web link, shown as text only: javascript:alert(1)')).toBeVisible();
    await expect(page.locator('a.link-card')).toHaveCount(0);

    await page.getByLabel('Source URL').fill('https://example.com/ref?x=1');
    await page.getByRole('button', { name: 'Save details' }).click();
    const link = page.getByRole('link', { name: /Open source/ });
    await expect(link).toHaveAttribute('href', 'https://example.com/ref?x=1');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('target', '_blank');

    // After a reload the saved values come back when the item is selected again.
    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await clickStoredItem(page, (await readStoredItem(page))!);
    await expect(page.getByLabel('Author')).toHaveValue('Ada Lovelace');
    await expect(page.getByLabel('Tags')).toHaveValue('palette, spring');
  });

  test('refuses a tag that is too long and changes nothing', async ({ page }) => {
    await page.getByLabel('Tags').fill('x'.repeat(41));
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByRole('alert')).toContainText('40 characters or fewer');
    await expect.poll(async () => (await readStoredItem(page))?.content.tags ?? []).toEqual([]);
  });

  test('search finds an item by tag and selects it from the results', async ({ page }) => {
    await page.getByLabel('Tags').fill('lantern');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect.poll(async () => (await readStoredItem(page))?.content.tags).toEqual(['lantern']);
    const tagged = (await readStoredItem(page))!;
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');

    await page.getByLabel('Search items').fill('LANTERN');
    const results = page.getByRole('complementary', { name: 'Search results' });
    await expect(results.getByText('1 match', { exact: true })).toBeVisible();
    await results.getByRole('button').first().click();
    await expect(page.locator('.board')).toHaveAttribute('data-selected', tagged.id);
    await expect(page.getByLabel('Tags')).toHaveValue('lantern');
  });

  test('nested boards: create, open, add an item, go back, rename', async ({ page }) => {
    const board = page.locator('.board');
    const crumbs = page.getByRole('navigation', { name: 'Board path' });

    await page.getByRole('button', { name: 'Add board' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');
    await page.getByRole('button', { name: 'Open board' }).click();
    await expect(crumbs).toContainText('Main board');
    await expect(crumbs).toContainText('Untitled board');
    await expect(board).toHaveAttribute('data-total-items', '0');

    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(board).toHaveAttribute('data-total-items', '1');

    await crumbs.getByRole('button', { name: 'Main board' }).click();
    await expect(board).toHaveAttribute('data-total-items', '2');

    // Find the card by its type rather than its position in storage. It is the newest item, so it sits on top of the note.
    const card = (await readStoredDoc(page)).items.find((item) => item.type === 'board')!;
    expect(card.boardId).toBe('root');
    await clickStoredItem(page, card);
    await page.getByLabel('Name').fill('Trip');
    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('button', { name: 'Open board' }).click();
    await expect(crumbs).toContainText('Trip');
  });
});

test.describe('moodboard shortcuts for boards and search', () => {
  test('Enter opens the selected board card and / focuses search', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
    await page.getByRole('button', { name: 'Add board' }).click();
    await expect(page.getByRole('form', { name: 'Board details' })).toBeVisible();
    await page.locator('.board').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('navigation', { name: 'Board path' })).toContainText('Untitled board');

    await page.keyboard.press('/');
    await expect(page.getByLabel('Search items')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Search items')).not.toBeFocused();
  });
});

test.describe('moodboard upgrade', () => {
  test('a board saved in schema version 1 opens on the main board and is upgraded on the next save', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
    // Write a version 1 document the way the previous release stored it.
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('visuality-moodboard');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('doc', 'readwrite');
        const legacy = { schemaVersion: 1, items: [{ id: 'legacy-note', type: 'note', x: 40, y: 40, w: 240, h: 140, z: 1, content: { text: 'Saved before boards' }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] };
        tx.objectStore('doc').put(legacy, 'current');
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    }));
    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect(page.getByRole('navigation', { name: 'Board path' })).toContainText('Main board');

    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');
    const stored = await page.evaluate(() => new Promise<{ schemaVersion: number; boards: unknown[]; items: Array<{ boardId: string }> }>((resolve, reject) => {
      const open = indexedDB.open('visuality-moodboard');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const read = open.result.transaction('doc').objectStore('doc').get('current');
        read.onsuccess = () => {
          open.result.close();
          resolve(read.result);
        };
        read.onerror = () => reject(read.error);
      };
    }));
    expect(stored.schemaVersion).toBe(2);
    expect(stored.boards).toHaveLength(1);
    expect(stored.items.every((item) => item.boardId === 'root')).toBe(true);
  });
});

type BandSpec = { width: number; height: number; bands: string[] };

/** Adds PNG images made of vertical colour bands, drawn in the page. Waits until the status shows `total` items. */
async function addBandImages(page: Page, specs: BandSpec[], total: number): Promise<void> {
  await page.evaluate(async (list) => {
    const transfer = new DataTransfer();
    for (const [index, spec] of list.entries()) {
      const canvas = document.createElement('canvas');
      canvas.width = spec.width;
      canvas.height = spec.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No canvas');
      const band = spec.width / spec.bands.length;
      spec.bands.forEach((color, i) => {
        context.fillStyle = color;
        context.fillRect(i * band, 0, band + 1, spec.height);
      });
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
      transfer.items.add(new File([blob], `bands-${index}.png`, { type: 'image/png' }));
    }
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Choose images"]');
    if (!input) throw new Error('No file input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, specs);
  await expect(page.getByRole('status')).toContainText(`${total} ${total === 1 ? 'item' : 'items'} · saved on this device`, { timeout: 60_000 });
}

test.describe('moodboard reference mode', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

  test('flips and greys an image in reference view, and the choice is saved', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.locator('input[aria-label="Choose images"]').setInputFiles(PNG);
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.keyboard.press('f');

    const view = page.getByRole('dialog', { name: /Reference view/ });
    await expect(view).toBeVisible();
    await view.getByRole('button', { name: 'Flip horizontally' }).click();
    await expect(view.getByRole('button', { name: 'Flip horizontally' })).toHaveAttribute('aria-pressed', 'true');
    await view.getByRole('button', { name: 'Grayscale' }).click();
    await expect(page.locator('.focus-image')).toHaveCSS('filter', 'grayscale(1)');
    await expect.poll(async () => (await readStoredItem(page))?.content.flipH).toBe(true);
    await expect.poll(async () => (await readStoredItem(page))?.content.grayscale).toBe(true);

    await page.keyboard.press('Escape');
    await expect(view).toBeHidden();
    await page.reload();
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.keyboard.press('f');
    await expect(page.getByRole('button', { name: 'Grayscale' })).toHaveAttribute('aria-pressed', 'true');
    // The board draws the same flipped, greyscale image without errors.
    await page.keyboard.press('Escape');
    await expect(page.locator('.board')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('the colour picker reads the pixel under the pointer, mirrored when the image is flipped', async ({ page }) => {
    // Three bands: red on the left third, green in the middle, blue on the right.
    await addBandImages(page, [{ width: 120, height: 60, bands: ['#ff0000', '#00ff00', '#0000ff'] }], 1);
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.keyboard.press('f');
    const box = (await page.locator('.focus-image').boundingBox())!;
    // 15% across the image, halfway down: inside the left (red) band.
    const spot = { x: box.x + box.width * 0.15, y: box.y + box.height * 0.5 };

    await page.mouse.click(spot.x, spot.y);
    await expect(page.locator('.focus-picks')).toContainText('Picked #ff0000');

    // Flipping mirrors the picture, so the same screen spot now shows the blue band.
    await page.getByRole('button', { name: 'Flip horizontally' }).click();
    await expect(page.getByRole('button', { name: 'Flip horizontally' })).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(spot.x, spot.y);
    await expect(page.locator('.focus-picks')).toContainText('Picked #0000ff');
  });

  test('extracts a palette of the image colours, saved with the item', async ({ page }) => {
    await addBandImages(page, [{ width: 120, height: 60, bands: ['#ff0000', '#00ff00', '#0000ff'] }], 1);
    await expect.poll(async () => (await readStoredItem(page))?.content.palette?.length ?? 0).toBeGreaterThan(0);
    const palette = (await readStoredItem(page))!.content.palette!;
    // WebP thumbnails are lossy, so each colour is checked to be close to the expected band rather than equal to it.
    const near = (hex: string, [r, g, b]: [number, number, number]) => {
      const n = parseInt(hex.slice(1), 16);
      return Math.abs(((n >> 16) & 255) - r) + Math.abs(((n >> 8) & 255) - g) + Math.abs((n & 255) - b) < 90;
    };
    for (const expected of [[255, 0, 0], [0, 255, 0], [0, 0, 255]] as Array<[number, number, number]>) {
      expect(palette.some((hex: string) => near(hex, expected))).toBe(true);
    }
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.keyboard.press('f');
    await expect(page.getByRole('dialog').getByRole('button', { name: /^Pick #/ })).toHaveCount(palette.length);
  });

  test('arrange lays items out without overlap, the same way each time', async ({ page }) => {
    await addBandImages(
      page,
      [
        { width: 300, height: 200, bands: ['#ff0000'] },
        { width: 200, height: 300, bands: ['#0000ff'] },
        { width: 320, height: 240, bands: ['#00ff00'] },
      ],
      3,
    );
    await expect.poll(async () => (await readStoredItem(page, 2))?.content.palette?.length ?? 0).toBeGreaterThan(0);

    const positions = async () => Promise.all([0, 1, 2].map(async (i) => (await readStoredItem(page, i))!));
    await page.getByRole('button', { name: 'Arrange items by colour' }).click();
    const first = await positions();
    for (const [index, a] of first.entries()) {
      for (const b of first.slice(index + 1)) {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
    }

    await page.getByRole('button', { name: 'Arrange items by colour' }).click();
    await page.getByRole('button', { name: 'Arrange items by colour' }).click();
    const again = await positions();
    expect(again.map((item) => [item.x, item.y])).toEqual(first.map((item) => [item.x, item.y]));
  });
});

/** Base64 of raw bytes, without Node's Buffer. */
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Reads the whole saved document from IndexedDB. */
function readStoredDoc(page: Page): Promise<{ schemaVersion: number; boards: Array<{ id: string; title: string; parentId: string | null }>; items: StoredItem[] }> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('visuality-moodboard');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const read = request.result.transaction('doc').objectStore('doc').get('current');
      read.onsuccess = () => {
        request.result.close();
        resolve(read.result);
      };
      read.onerror = () => reject(read.error);
    };
  }));
}

test.describe('moodboard archive, PNG export and quota', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

  test('exports a ZIP and restores positions, sources and nested boards exactly in a new profile', async ({ page, browser }, testInfo) => {
    await page.locator('input[aria-label="Choose images"]').setInputFiles(PNG);
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.getByLabel('Source URL').fill('https://example.com/lamp');
    await page.getByLabel('Author').fill('Ada, L.');
    await page.getByLabel('Date').fill('2026-03-14');
    await page.getByLabel('Note', { exact: true }).fill('Brass lamp');
    await page.getByLabel('Tags').fill('warm, brass');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect.poll(async () => (await readStoredItem(page))?.source?.author).toBe('Ada, L.');

    // A note moved with the keyboard, so its position is not the default one.
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');
    await clickStoredItem(page, (await readStoredItem(page, 1))!);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');

    // A nested board: add a card, open it with Enter, and put a note inside.
    await page.getByRole('button', { name: 'Add board' }).click();
    await expect(page.getByRole('status')).toContainText('3 items · saved on this device');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('4 items · saved on this device');
    await expect.poll(async () => (await readStoredDoc(page)).boards.length).toBe(2);

    const before = await readStoredDoc(page);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export ZIP archive' }).click();
    const zipPath = testInfo.outputPath('moodboard-archive.zip');
    await (await downloadPromise).saveAs(zipPath);

    // What is inside the archive: the manifest, the original, and a readable sources list.
    const entries = unzipSync(readFileSync(zipPath));
    expect(Object.keys(entries).sort()).toEqual(expect.arrayContaining(['manifest.json', 'sources.csv', 'originals/0.png']));
    expect(strFromU8(entries['sources.csv'])).toContain('https://example.com/lamp');

    // A fresh profile (empty storage) restores the archive exactly.
    const fresh = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    try {
      const other = await fresh.newPage();
      await other.goto('/');
      await expect(other.getByRole('status')).toContainText('saved on this device');
      await other.locator('input[aria-label="Choose ZIP archive"]').setInputFiles(zipPath);
      await expect(other.getByRole('status')).toContainText('4 items · saved on this device');
      expect(await readStoredDoc(other)).toEqual(before);
    } finally {
      await fresh.close();
    }
  });

  test('a full storage quota shows a clear error and loses nothing', async ({ page }, testInfo) => {
    // Makes IndexedDB writes fail with the same error a full quota produces. The app's real error handling runs.
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
        if ((window as unknown as { quotaFull?: boolean }).quotaFull) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        return put.apply(this, args);
      } as typeof put;
    });
    await page.reload();
    await expect(page.getByRole('status')).toContainText('saved on this device');

    await page.getByRole('button', { name: 'Add note' }).click();
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');
    const zipPath = testInfo.outputPath('two-items.zip');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export ZIP archive' }).click();
    await (await downloadPromise).saveAs(zipPath);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    const before = await readStoredDoc(page);

    await page.evaluate(() => { (window as unknown as { quotaFull?: boolean }).quotaFull = true; });
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('alert')).toContainText('Device storage is full. Nothing was changed.');
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    // Restoring a larger archive while full is refused too, and the stored board is unchanged.
    await page.locator('input[aria-label="Choose ZIP archive"]').setInputFiles(zipPath);
    await expect(page.getByRole('alert')).toContainText('Device storage is full');
    expect(await readStoredDoc(page)).toEqual(before);

    // Once space is available, the same actions work, and the stored board is still the one before the failures.
    await page.evaluate(() => { (window as unknown as { quotaFull?: boolean }).quotaFull = false; });
    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    expect(await readStoredDoc(page)).toEqual(before);
  });

  test('restores a version 1 JSON backup and moves its items to the main board', async ({ page }, testInfo) => {
    const png = `data:image/png;base64,${toBase64(readFileSync(PNG))}`;
    const now = new Date().toISOString();
    const backupPath = testInfo.outputPath('v1-backup.json');
    writeFileSync(backupPath, JSON.stringify({
      format: 'visuality-moodboard-backup',
      schemaVersion: 1,
      doc: {
        schemaVersion: 1,
        items: [
          { id: 'legacy-note', type: 'note', x: 40, y: 40, w: 220, h: 120, z: 1, content: { text: 'From version one' }, createdAt: now, updatedAt: now },
          { id: 'legacy-image', type: 'image', x: 300, y: 40, w: 120, h: 80, z: 2, content: { originalKey: 'legacy-original', thumbKey: 'legacy-thumb', mime: 'image/png', pixelWidth: 1, pixelHeight: 1 }, source: { url: 'https://example.com/old' }, createdAt: now, updatedAt: now },
        ],
      },
      blobs: { 'legacy-original': png, 'legacy-thumb': png },
    }));

    await page.locator('input[aria-label="Choose JSON backup"]').setInputFiles(backupPath);
    await expect(page.getByRole('status')).toContainText('2 items · saved on this device');
    const stored = await readStoredDoc(page);
    expect(stored.schemaVersion).toBe(2);
    expect(stored.boards.map((board) => board.id)).toEqual(['root']);
    expect(stored.items.map((item) => item.boardId)).toEqual(['root', 'root']);
    expect(stored.items[0].content).toMatchObject({ text: 'From version one' });
    expect(stored.items[1].source).toEqual({ url: 'https://example.com/old' });
  });

  test('exports the current board as a PNG that honours a flip and keeps the colours', async ({ page }, testInfo) => {
    await addBandImages(page, [{ width: 120, height: 60, bands: ['#ff0000', '#00ff00', '#0000ff'] }], 1);
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.keyboard.press('f');
    await page.getByRole('button', { name: 'Flip horizontally' }).click();
    await page.keyboard.press('Escape');
    const item = (await readStoredItem(page))!;

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export this board as PNG' }).click();
    const pngPath = testInfo.outputPath('board.png');
    await (await downloadPromise).saveAs(pngPath);
    const bytes = readFileSync(pngPath);
    expect(String.fromCharCode(...bytes.subarray(1, 4))).toBe('PNG');

    // Decode in the browser and sample the left and right thirds of the picture.
    const sample = await page.evaluate(async ({ base64, w, h }: { base64: string; w: number; h: number }) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      // The export pads each item by 24 px on every side.
      const at = (fx: number) => Array.from(context.getImageData(Math.round(24 + w * fx), Math.round(24 + h / 2), 1, 1).data.slice(0, 3));
      return { width: bitmap.width, height: bitmap.height, left: at(1 / 6), right: at(5 / 6), expectedWidth: w + 48 };
    }, { base64: toBase64(bytes), w: item.w, h: item.h });

    expect(sample.width).toBe(sample.expectedWidth);
    // Flipped: the blue band is now on the left, and the red band on the right.
    const [lr, lg, lb] = sample.left;
    const [rr, rg, rb] = sample.right;
    expect(lb).toBeGreaterThan(200);
    expect(lr).toBeLessThan(80);
    expect(rr).toBeGreaterThan(200);
    expect(rg).toBeLessThan(80);
    expect(rb).toBeLessThan(80);
    expect(lg).toBeLessThan(80);
  });

  test('the PNG export draws a grayscale image in grey', async ({ page }, testInfo) => {
    await addBandImages(page, [{ width: 120, height: 60, bands: ['#ff0000', '#00ff00', '#0000ff'] }], 1);
    await clickStoredItem(page, (await readStoredItem(page))!);
    await page.keyboard.press('f');
    await page.getByRole('button', { name: 'Grayscale' }).click();
    await page.keyboard.press('Escape');
    const item = (await readStoredItem(page))!;

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export this board as PNG' }).click();
    const pngPath = testInfo.outputPath('grey.png');
    await (await downloadPromise).saveAs(pngPath);
    const base64 = toBase64(readFileSync(pngPath));

    const centre = await page.evaluate(async ({ data, x, y }: { data: string; x: number; y: number }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      return Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3));
    }, { data: base64, x: Math.round(24 + item.w / 6), y: Math.round(24 + item.h / 2) });

    // The red band (the left third) is no longer red: its three channels are equal, within rounding.
    const [r, g, b] = centre;
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(4);
    expect(r).toBeGreaterThan(20);
  });
});
