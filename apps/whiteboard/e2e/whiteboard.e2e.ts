import { expect, test } from '@playwright/test';

test.describe('whiteboard browser smoke tests', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('canvas')).toBeVisible();
  });

  test('exposes the core board controls', async ({ page }) => {
    await expect(page.getByText('Whiteboard', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Note (N)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Draw (D)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a shareable live room' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Facilitate' })).toBeVisible();
  });

  test('runs timer and vote controls from the facilitation panel', async ({ page }) => {
    await page.getByRole('button', { name: 'Facilitate' }).click();
    const timer = page.locator('.fac-section').filter({ hasText: 'Session timer' });
    await timer.getByLabel('Minutes').fill('1');
    await timer.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(timer.locator('.timer-display')).toHaveText(/^00:(59|60)$/);

    const vote = page.locator('.fac-section').filter({ hasText: 'Dot vote' });
    await vote.getByRole('button', { name: 'Open 3-option vote' }).click();
    await expect(vote.getByRole('button', { name: /Option A/ })).toBeVisible();
    await vote.getByRole('button', { name: /Option A/ }).click();
    await expect(vote.getByRole('button', { name: /Option A/ })).toContainText('1 votes');
  });

  test('keeps private multiline writing local until reveal', async ({ page }) => {
    await page.getByRole('button', { name: 'Facilitate' }).click();
    const privateWriting = page.locator('.fac-section').filter({ hasText: 'Private writing' });
    await privateWriting.getByRole('button', { name: 'Start private writing' }).click();
    await privateWriting.getByLabel('Private writing draft').fill('First idea\n\nSecond idea');
    await expect(privateWriting.getByRole('button', { name: 'Reveal notes' })).toBeEnabled();

    await privateWriting.getByRole('button', { name: 'Reveal notes' }).click();
    await expect.poll(async () => page.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem('visuality.whiteboard.v1') ?? '{"items":[]}');
      return stored.items.map((item: { content?: { text?: string } }) => item.content?.text);
    })).toEqual(['First idea', 'Second idea']);
  });

  test('starts an SVG export download after adding a note', async ({ page }) => {
    await page.getByRole('button', { name: 'Note (N)' }).click();
    await page.locator('canvas').click({ position: { x: 240, y: 150 } });
    await page.getByText('Export', { exact: true }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'SVG', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('whiteboard.svg');
  });
});
