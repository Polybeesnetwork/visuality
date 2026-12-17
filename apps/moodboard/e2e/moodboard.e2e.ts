import { expect, test, type Page } from '@playwright/test';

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
