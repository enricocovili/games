import { expect, test } from '@playwright/test';

// Every game without its own spec: the solo table opens, deals, the bots move, card images load, no page errors.
const GAMES = ['tressette', 'setteemezzo', 'burraco', 'rummy', 'omaha', 'crazy8', 'scopa', 'scala40', 'pinnacola', 'holdem'];

for (const id of GAMES) {
  for (const vp of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
    test(`${id} solo smoke (${vp.name})`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/play/${id}`);
      await page.getByRole('button', { name: 'Press start' }).click();
      await expect(page.locator('.felt')).toBeVisible();
      await expect(page.getByRole('status').first()).not.toHaveText('', { timeout: 10_000 });
      await page.waitForTimeout(2500);
      // every card image on the table decoded (srcset variants exist for the size picked)
      const broken = await page.locator('.card img').evaluateAll((imgs) =>
        (imgs as HTMLImageElement[]).filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src));
      expect(broken).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}
