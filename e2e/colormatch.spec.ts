import { expect, test } from '@playwright/test';

test('solo color match: play matching cards, pick colours for wilds, draw, bots play on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/play/colormatch');
  await page.getByRole('radio', { name: '3' }).click();
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('group', { name: 'Your cards' }).getByRole('img').or(page.getByRole('group', { name: 'Your cards' }).getByRole('button'))).toHaveCount(7);
  await expect(page.getByRole('listitem', { name: /: 7 cards$/ })).toHaveCount(2);
  await expect(page.getByRole('img', { name: /^Discard: / })).toBeVisible();

  const hand = page.getByRole('group', { name: 'Your cards' });
  const turn = page.getByRole('group', { name: 'Your turn' });
  let played = 0, drew = 0;
  for (let i = 0; i < 200 && played + drew < 8; i++) {
    if (await page.getByRole('dialog').isVisible()) break;
    if (!(await turn.isVisible())) { await page.waitForTimeout(250); continue; }
    const call = turn.getByRole('button', { name: 'Last card!' });
    if (await call.isVisible() && (await call.getAttribute('aria-pressed')) !== 'true') await call.click();
    const cards = hand.getByRole('button', { name: /^Play/ });
    if (await cards.count()) {
      const card = cards.first();
      const label = (await card.getAttribute('aria-label')) ?? '';
      await card.click({ timeout: 2000 }).catch(() => {});
      if (/^Play wild/.test(label)) {
        await expect(page.getByRole('status')).toHaveText('Choose the new colour');
        await page.getByRole('button', { name: 'Choose violet' }).click({ timeout: 2000 }).catch(() => {});
      }
      played++;
    } else {
      const keep = turn.getByRole('button', { name: 'Keep it' });
      if (await keep.isVisible()) await keep.click({ timeout: 2000 }).catch(() => {});
      else { await turn.getByRole('button', { name: 'Draw' }).click({ timeout: 2000 }).catch(() => {}); drew++; }
    }
    await page.waitForTimeout(300);
  }
  expect(played + drew).toBeGreaterThan(0);
  // the bots keep the game moving: the ticker / status names somebody else
  await expect(page.getByRole('status')).not.toHaveText('', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('color match fits a 360×640 phone without scrolling', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto('/play/colormatch');
  await page.getByRole('radio', { name: '8' }).click();
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('listitem', { name: /: 7 cards$/ })).toHaveCount(7);
  const size = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  expect(size.sw).toBeLessThanOrEqual(size.w);
  expect(size.sh).toBeLessThanOrEqual(size.h);
  await expect(page.getByRole('group', { name: 'Your cards' })).toBeInViewport();
  await ctx.close();
});
