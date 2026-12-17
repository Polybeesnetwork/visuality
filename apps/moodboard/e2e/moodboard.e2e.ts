import { expect, test } from '@playwright/test';

// Fixtures: a 1x1 PNG (exercises real decode, thumbnail and IndexedDB storage) and an SVG that must be refused.
const PNG = new URL('./fixtures/reference.png', import.meta.url).pathname;
const SVG = new URL('./fixtures/vector.svg', import.meta.url).pathname;

test.describe('moodboard browser tests', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('saved on this device');
  });

  test('adds an image, keeps it after reload, and shows the saved count', async ({ page }) => {
    await page.locator('input[type="file"]').setInputFiles(PNG);
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });

  test('drags a note and keeps its new position after reload', async ({ page }) => {
    const readFirstItem = () => page.evaluate(() => new Promise<{ x: number; y: number } | null>((resolve, reject) => {
      const request = indexedDB.open('visuality-moodboard');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const read = request.result.transaction('doc').objectStore('doc').get('current');
        read.onsuccess = () => resolve((read.result?.items?.[0] as { x: number; y: number } | undefined) ?? null);
        read.onerror = () => reject(read.error);
      };
    }));

    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(readFirstItem).not.toBeNull();
    const before = (await readFirstItem())!;

    const board = await page.locator('.board').boundingBox();
    if (!board) throw new Error('Board not visible');
    const start = { x: board.x + before.x + 60, y: board.y + before.y + 40 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 80, start.y + 30, { steps: 8 });
    await page.mouse.move(start.x + 150, start.y + 60, { steps: 8 });
    await page.mouse.up();

    await expect.poll(async () => (await readFirstItem())!.x).toBeGreaterThan(before.x + 100);
    const moved = (await readFirstItem())!;
    await page.reload();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
    await expect.poll(async () => (await readFirstItem())!.x).toBe(moved.x);
    expect((await readFirstItem())!.y).toBe(moved.y);
  });

  test('adds a note from the toolbar and rejects unsupported files', async ({ page }) => {
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');

    await page.locator('input[type="file"]').setInputFiles(SVG);
    await expect(page.getByRole('alert')).toContainText('Only PNG, JPEG, WebP and GIF images can be added');
    await expect(page.getByRole('status')).toContainText('1 item · saved on this device');
  });
});
