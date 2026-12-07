import { expect, test } from '@playwright/test';

test('solo rabbits: roll, set dice aside, take tiles while bots play', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/play/rabbits');
  await page.getByRole('radio', { name: '2' }).click();
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('status')).toHaveText('Your turn: roll the dice');
  await expect(page.getByRole('img', { name: /tile 21, 1 rabbit/ })).toBeVisible();

  const turn = page.getByRole('group', { name: 'Your turn' });
  let mine = 0;
  for (let i = 0; i < 200 && mine < 3; i++) {
    if (await page.getByRole('dialog').isVisible()) break;
    const keep = page.getByRole('button', { name: /^Set aside the/ });
    const take = turn.getByRole('button', { name: /^(Take|Steal)/ });
    const roll = turn.getByRole('button', { name: /^Roll/ });
    if (await keep.count()) await keep.last().click({ timeout: 2000 }).catch(() => {});
    else if (await take.count()) { await take.first().click({ timeout: 2000 }).catch(() => {}); mine++; }
    else if (await roll.count()) await roll.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(300);
  }
  // somebody has taken a tile, or a bust turned one over
  await expect(page.getByText(/^\d+ tiles?$/).or(page.getByRole('img', { name: /out of the game/ })).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});
