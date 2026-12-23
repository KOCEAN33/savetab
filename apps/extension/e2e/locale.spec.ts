import { expect, test } from './fixtures';

test('the language setting turns the page Korean at once', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#settings`);
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

  // The page reloads itself when the device language changes.
  await page.getByLabel('Language').selectOption('한국어');
  await expect(page.getByRole('heading', { name: '설정', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await expect(page.getByRole('banner').getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(page.getByLabel('언어')).toHaveValue('ko');
});
