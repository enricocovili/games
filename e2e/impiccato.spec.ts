import { expect, test } from '@playwright/test';

test('Impiccato keeps the word secret and rotates the setter in an online room', async ({ browser, page: host, baseURL }) => {
  test.setTimeout(25_000);
  const second = await browser.newContext({ baseURL, locale: 'en-US' });
  const third = await browser.newContext({ baseURL, locale: 'en-US' });
  try {
    const guest = await second.newPage();
    const other = await third.newPage();
    await host.goto('/r/new?game=impiccato&n=3');
    await expect(host).toHaveURL(/\/r\/[A-Z]{5}$/);
    await guest.goto(host.url());
    await expect(guest.getByRole('button', { name: 'Sit here' })).toHaveCount(1);
    await other.goto(host.url());
    await expect(host.getByRole('button', { name: 'Sit here' })).toHaveCount(0);
    await host.getByRole('button', { name: 'Start game' }).click();

    await expect(guest.getByRole('heading', { name: /is choosing a word/ })).toBeVisible();
    await expect(guest.getByLabel('Secret word')).toHaveCount(0);
    await host.getByLabel('Secret word').fill('caffè');
    await host.getByRole('button', { name: 'Confirm' }).click();
    await expect(host.getByRole('img', { name: 'Word C, A, F, F, È' })).toBeVisible();
    await expect(guest.getByRole('img', { name: 'Word blank, blank, blank, blank, blank' })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Guess word', exact: true })).toBeDisabled();

    await guest.getByLabel('Guess the whole word').fill('pane');
    await guest.getByRole('button', { name: 'Guess word', exact: true }).click();
    await expect(other.getByText('Mistakes 1/6')).toBeVisible();
    await expect(other.getByText('Your turn', { exact: true })).toBeVisible();
    await other.getByLabel('Guess the whole word').fill('caffe');
    await other.getByLabel('Guess the whole word').press('Enter');
    await expect(host.getByRole('dialog')).toContainText('The word was CAFFÈ');
    await expect(guest.getByRole('dialog')).toContainText('You win');

    await host.getByRole('button', { name: 'Next round' }).click();
    await expect(guest.getByRole('heading', { name: 'Choose the secret word' })).toBeVisible();
    await expect(host.getByRole('heading', { name: /is choosing a word/ })).toBeVisible();
  } finally {
    await Promise.all([second.close(), third.close()]);
  }
});

test('Impiccato starts a random word in solo mode and accepts whole-word attempts on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/play/impiccato');
  await page.getByRole('button', { name: 'Press start' }).click();
  await expect(page.getByRole('group', { name: 'Letter keyboard' })).toBeVisible();
  await expect(page.getByLabel('Secret word')).toHaveCount(0);
  await page.getByLabel('Guess the whole word').fill('jjjj');
  await page.getByRole('button', { name: 'Guess word', exact: true }).click();
  await expect(page.getByText('Mistakes 1/6')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Wrong word');
  await page.getByRole('button', { name: 'A', exact: true }).click();
  await expect(page.getByRole('button', { name: /^A, / })).toBeDisabled();
});
