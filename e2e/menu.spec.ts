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
