import { expect, test } from '@playwright/test';

test('menu: keyboard navigation, search and start', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Select game' })).toBeVisible();
  const current = page.locator('[aria-current="true"]');
  await expect(current).toContainText('Briscola');
  // no click or focus first: the arrows work as soon as the page opens
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[aria-current="true"]')).toContainText('Scopa');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('[aria-current="true"]')).toContainText('Briscola');
  // and after using the on-screen ▼ button
  await page.getByRole('button', { name: 'Next game' }).click();
  await expect(page.locator('[aria-current="true"]')).toContainText('Scopa');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('[aria-current="true"]')).toContainText('Briscola');
  await page.getByLabel('Search').fill('poker');
  await expect(page.locator('[aria-current="true"]')).toContainText('Hold');
  await page.getByLabel('Search').fill('zzzz');
  await expect(page.getByText('No games found')).toBeVisible();
  await page.getByLabel('Search').fill('bris');
  await page.getByLabel('Search').press('Enter');
  await expect(page).toHaveURL(/\/play\/briscola$/);
});

test('language toggle switches to Italian and persists', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'IT', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Scegli il gioco' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Scegli il gioco' })).toBeVisible();
});

test('rules and credits pages render', async ({ page }) => {
  await page.goto('/rules/briscola');
  await expect(page.getByRole('heading', { name: /How to play Briscola/ })).toBeVisible();
  await page.goto('/credits');
  await expect(page.getByRole('heading', { name: 'Card images' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Carte .* al completo|Asso/ }).first()).toBeVisible();
});

test('menu on a phone: swipe through the list, start from the bottom bar', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto('/');
  const bar = page.getByRole('navigation', { name: 'Menu controls' });
  await expect(bar).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next game' })).toHaveCount(1); // the list's own ▲/▼ give way to the bar
  // swipe up on the list: the selection walks down
  const box = (await page.locator('.menu__view').boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 4; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 20 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('[aria-current="true"]')).toContainText('Tressette');
  await bar.getByRole('button', { name: 'Previous game' }).click();
  await expect(page.locator('[aria-current="true"]')).toContainText('Scopa');
  await bar.getByRole('link', { name: /Start/ }).click();
  await expect(page).toHaveURL(/\/play\/scopa$/);
  await ctx.close();
});
