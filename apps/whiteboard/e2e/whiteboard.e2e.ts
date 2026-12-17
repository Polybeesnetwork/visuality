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

  test('hydrates timer and vote state for a late-joining browser context', async ({ page, browser }) => {
    await page.getByRole('button', { name: 'Start a shareable live room' }).click();
    await expect(page.locator('.room-status')).toContainText('here', { timeout: 15_000 });
    const roomUrl = new URL(page.url());
    roomUrl.searchParams.delete('seed');

    await page.getByRole('button', { name: 'Facilitate' }).click();
    const timer = page.locator('.fac-section').filter({ hasText: 'Session timer' });
    await timer.getByLabel('Minutes').fill('1');
    await timer.getByRole('button', { name: 'Start', exact: true }).click();
    const vote = page.locator('.fac-section').filter({ hasText: 'Dot vote' });
    await vote.getByRole('button', { name: 'Open 3-option vote' }).click();
    await vote.getByRole('button', { name: /Option B/ }).click();
    await expect(vote.getByRole('button', { name: /Option B/ })).toContainText('1 votes');

    const guestContext = await browser.newContext();
    try {
      const guest = await guestContext.newPage();
      await guest.goto(roomUrl.toString());
      await expect(guest.locator('.room-status')).toContainText('here', { timeout: 15_000 });
      await expect(page.locator('.room-status')).toContainText('2 here', { timeout: 15_000 });
      await guest.getByRole('button', { name: 'Facilitate' }).click();
      const guestTimer = guest.locator('.fac-section').filter({ hasText: 'Session timer' });
      // The host started a 1-minute shared deadline; a guest that failed to hydrate would show the 05:00 default.
      await expect(guestTimer.locator('.timer-display')).toHaveText(/^00:[0-5]\d$/);
      const guestVote = guest.locator('.fac-section').filter({ hasText: 'Dot vote' });
      await expect(guestVote.getByRole('button', { name: /Option B/ })).toContainText('1 votes');
    } finally {
      await guestContext.close();
    }
  });

  test('converges notes made offline in two browser contexts after reconnect', async ({ page, browser }) => {
    await page.getByRole('button', { name: 'Start a shareable live room' }).click();
    await expect(page.locator('.room-status')).toContainText('here', { timeout: 15_000 });
    const roomUrl = new URL(page.url());
    roomUrl.searchParams.delete('seed');
    const roomId = roomUrl.searchParams.get('room');
    if (!roomId) throw new Error('Room URL did not contain a room code');

    const guestContext = await browser.newContext();
    try {
      const guest = await guestContext.newPage();
      await guest.goto(roomUrl.toString());
      await expect(guest.locator('.room-status')).toContainText('here', { timeout: 15_000 });
      await expect(page.locator('.room-status')).toContainText('2 here', { timeout: 15_000 });

      await page.context().setOffline(true);
      await guestContext.setOffline(true);
      await page.getByRole('button', { name: 'Note (N)' }).click();
      await page.locator('canvas').click({ position: { x: 240, y: 150 } });
      await guest.getByRole('button', { name: 'Note (N)' }).click();
      await guest.locator('canvas').click({ position: { x: 520, y: 210 } });

      const roomKey = `visuality.whiteboard.v1.room.${roomId}`;
      await expect.poll(async () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{"items":[]}').items.length, roomKey)).toBe(1);
      await expect.poll(async () => guest.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{"items":[]}').items.length, roomKey)).toBe(1);

      await page.context().setOffline(false);
      await guestContext.setOffline(false);
      await expect(page.locator('.room-status')).toContainText('2 here', { timeout: 20_000 });
      await expect.poll(async () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{"items":[]}').items.length, roomKey), { timeout: 20_000 }).toBe(2);
      await expect.poll(async () => guest.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{"items":[]}').items.length, roomKey), { timeout: 20_000 }).toBe(2);
    } finally {
      await guestContext.close();
    }
  });

  test('creates an ellipse shape that persists and exports as an ellipse', async ({ page }) => {
    await page.getByRole('button', { name: 'Ellipse' }).click();
    await page.locator('canvas').click({ position: { x: 300, y: 200 } });
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('visuality.whiteboard.v1') ?? '{"items":[]}').items.map((item: { type: string; content: { shape?: string } }) => `${item.type}:${item.content.shape}`))).toEqual(['shape:ellipse']);

    await page.getByText('Export', { exact: true }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'SVG', exact: true }).click();
    const stream = await (await downloadPromise).createReadStream();
    let svg = '';
    if (stream) for await (const chunk of stream) svg += String(chunk);
    expect(svg).toContain('<ellipse ');
  });

  test('restores a board from its exported JSON file', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Note (N)' }).click();
    await page.locator('canvas').click({ position: { x: 240, y: 150 } });
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('visuality.whiteboard.v1') ?? '{"items":[]}').items.length)).toBe(1);

    await page.getByText('Export', { exact: true }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'JSON', exact: true }).click();
    const exported = testInfo.outputPath('whiteboard.json');
    await (await downloadPromise).saveAs(exported);

    await page.evaluate(() => localStorage.removeItem('visuality.whiteboard.v1'));
    await page.reload();
    await expect(page.locator('canvas')).toBeVisible();
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('visuality.whiteboard.v1') ?? '{"items":[]}').items.length)).toBe(0);

    await page.locator('input[type="file"]').setInputFiles(exported);
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('visuality.whiteboard.v1') ?? '{"items":[]}').items.map((item: { type: string }) => item.type))).toEqual(['note']);
  });
});
