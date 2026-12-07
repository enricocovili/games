import { expect, test, Page } from '@playwright/test';

/** Click my first playable card whenever it's my turn, until the result overlay appears. */
async function playToEnd(page: Page) {
  const overlay = page.getByRole('dialog');
  for (let i = 0; i < 400; i++) {
    if (await overlay.isVisible()) return;
    const card = page.locator('button.card--btn:not([disabled])').first();
    if (await card.isVisible().catch(() => false)) await card.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  throw new Error('game did not end');
}

test('solo briscola: play a whole game to the result screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/play/briscola');
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('status')).toHaveText(/Your turn|Waiting|take/);
  await expect(page.locator('img[src^="/cards/"]').first()).toBeVisible();
  await playToEnd(page);
  await expect(page.getByRole('heading', { name: /You win|Game over|Draw/ })).toBeVisible();
  await page.getByRole('button', { name: /Play again|Continue/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('online briscola: two browsers, share link, play, reload keeps the seat', async ({ browser }) => {
  const ctxA = await browser.newContext({ locale: 'en-US' });
  const ctxB = await browser.newContext({ locale: 'en-US' });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await a.goto('/r/new?game=briscola');
  await expect(a).toHaveURL(/\/r\/[A-Z]{5}$/);
  const url = a.url();
  await b.goto(url);
  await expect(a.getByText('Seat 2')).toBeVisible();
  await expect(b.getByText('Waiting for the host to start')).toBeVisible();
  await a.getByRole('button', { name: 'Start game' }).click();
  await expect(a.locator('button.card--btn')).toHaveCount(3);
  await expect(b.locator('button.card--btn')).toHaveCount(3);

  // play a few cards, whoever is on turn
  for (let i = 0; i < 6; i++) {
    for (const p of [a, b]) {
      const c = p.locator('button.card--btn:not([disabled])').first();
      if (await c.isVisible().catch(() => false)) { await c.click({ timeout: 2000 }).catch(() => {}); break; }
    }
    await a.waitForTimeout(1400);
  }
  // B reloads and keeps a 3-card hand in the same room
  await b.reload();
  await expect(b.locator('button.card--btn')).toHaveCount(3, { timeout: 10_000 });
  await expect(b.getByText(/Room [A-Z]{5}/)).toBeVisible();
  await ctxA.close();
  await ctxB.close();
});
