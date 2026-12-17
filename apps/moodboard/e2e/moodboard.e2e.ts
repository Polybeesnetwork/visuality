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
