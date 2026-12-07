import { expect, test } from '@playwright/test';

test('solo hopping pigs: play cards, target pigs with jolly and mud, bots play on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/play/pigs');
  await page.getByRole('radio', { name: '2' }).click();
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('status')).toHaveText('Your turn: play a card');
  // six pigs at the start, two of them mine
  await expect(page.getByRole('img', { name: /pig, start/ })).toHaveCount(6);
  await expect(page.getByRole('img', { name: /\(yours\)$/ })).toHaveCount(2);

  const hand = page.getByRole('group', { name: 'Your cards' });
  let mine = 0;
  for (let i = 0; i < 120 && mine < 4; i++) {
    if (await page.getByRole('dialog').isVisible()) break;
    const cards = hand.getByRole('button', { name: /^Play/ });
    if (!(await cards.count())) { await page.waitForTimeout(300); continue; }
    const card = cards.first();
    const label = (await card.getAttribute('aria-label')) ?? '';
    await card.click({ timeout: 2000 }).catch(() => {});
    if (/Jolly|Mud/.test(label)) {
      await expect(page.getByRole('status')).toHaveText(/tap a pig/);
      await page.getByRole('button', { name: /^(Jolly|Mud) on the pink pig$/ }).click({ timeout: 2000 }).catch(() => {});
    }
    mine++;
    await page.waitForTimeout(300);
  }
  expect(mine).toBeGreaterThan(0);
  // something moved off the start
  await expect(page.getByRole('img', { name: /pig, (space \d+|finish)/ }).first()).toBeAttached({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('hopping pigs fits a 360×640 phone without scrolling', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto('/play/pigs');
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('status')).toHaveText('Your turn: play a card');
  const size = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
  expect(size.sw).toBeLessThanOrEqual(size.w);
  expect(size.sh).toBeLessThanOrEqual(size.h);
  await expect(page.getByRole('group', { name: 'Your cards' })).toBeInViewport();
  await ctx.close();
});
