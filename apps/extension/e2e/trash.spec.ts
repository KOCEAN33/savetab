import { expect, test } from './fixtures';

const TEXT = 'https://m1.example/ | M1\nhttps://m2.example/ | M2\nhttps://m3.example/ | M3';

test('a trashed unnamed group is named by its first link, moves back, and is emptied only when confirmed', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#io`);
  await page.getByRole('textbox', { name: 'Links to import' }).fill(TEXT);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Imported');

  await page.goto(`chrome-extension://${extensionId}/onetab.html`);
  const trashGroup = async () => {
    await page.getByRole('button', { name: 'More…' }).click();
    await page.getByRole('menuitem', { name: 'Move to trash' }).click();
    await expect(page.locator('.tab-link')).toHaveCount(0);
  };
  await trashGroup();

  await page.goto(`chrome-extension://${extensionId}/onetab.html#trash`);
  const trash = page.getByRole('region', { name: 'Trash' });
  const row = trash.getByRole('listitem');
  await expect(row).toContainText('M1');
  await expect(row).toContainText('and 2 more');
  await row.getByRole('button', { name: 'Move back' }).click();
  await expect(trash).toContainText('Trash is empty.');

  await page.goto(`chrome-extension://${extensionId}/onetab.html`);
  await expect(page.locator('.tab-link')).toHaveText(['M1', 'M2', 'M3']);
  await trashGroup();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#trash`);

  const asked: string[] = [];
  let answer = false;
  page.on('dialog', (d) => {
    asked.push(d.message());
    void (answer ? d.accept() : d.dismiss());
  });
  await trash.getByRole('button', { name: 'Empty trash' }).click();
  expect(asked).toEqual(['Permanently delete everything in the trash?']);
  await expect(row).toContainText('M1');
  answer = true;
  await trash.getByRole('button', { name: 'Empty trash' }).click();
  await expect(trash).toContainText('Trash is empty.');
});
