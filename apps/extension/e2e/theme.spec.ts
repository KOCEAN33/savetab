import { expect, test } from './fixtures';

test('the theme setting switches the page to the dark palette and back', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#settings`);
  // The body paints --color-ground. Its computed value is rgb(), which the CSS minifier cannot shorten.
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await page.getByLabel('Theme').selectOption('Dark');
  // DESIGN.md dark-ground #0e0e0e.
  await expect.poll(ground).toBe('rgb(14, 14, 14)');

  await page.getByLabel('Theme').selectOption('Automatic');
  // DESIGN.md ground #ebebeb.
  await expect.poll(ground).toBe('rgb(235, 235, 235)');
});
