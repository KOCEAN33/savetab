import { expect, listWith, onetabPage, openPages, sendWindow, test, treeRow } from './fixtures';

test('collapse hides a group’s tabs and expand brings them back', async ({ context, worker, extensionId }) => {
  await openPages(context, ['k1', 'k2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  const group = list.locator('main .group').first();
  await group.getByRole('button', { name: 'Collapse' }).click();
  await expect(group.locator('.tab-link')).toHaveCount(0);
  await group.getByRole('button', { name: 'Expand' }).click();
  await expect(group.locator('.tab-link')).toHaveText(['Page k1', 'Page k2']);
});

test('pages a long folder, and sorts groups A-Z', async ({ context, extensionId }) => {
  test.slow();
  const names = Array.from({ length: 52 }, (_, i) => [`G${String(i).padStart(2, '0')}`]);
  const page = await listWith(context, extensionId, names.slice(50));
  await page.locator('.list-page').evaluate((el, names) => {
    for (const [name] of names.toReversed()) {
      const data = new DataTransfer();
      data.setData('text/html', `<a href="https://${name}.example/">${name}</a>`);
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }
  }, names.slice(0, 50));

  const main = page.getByRole('main');
  await expect(main.locator('.group')).toHaveCount(50);
  await expect(main.locator('.tab-link').first()).toHaveText('G00');
  await main.getByRole('button', { name: 'Next 2' }).click();
  await expect(main.locator('.tab-link')).toHaveText(['G50', 'G51']);
  await main.getByRole('button', { name: 'Previous 50' }).click();
  await expect(main.locator('.group')).toHaveCount(50);

  // Dropped groups are unnamed, so name two and sort by name.
  for (const [i, name] of [
    [0, 'zebra'],
    [1, 'Apple'],
  ] as const) {
    await main.locator('.group').nth(i).getByRole('button', { name: 'More…' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.getByRole('textbox', { name: 'Group name' }).fill(name);
    await page.keyboard.press('Enter');
  }
  const sort = async (order: string) => {
    await treeRow(page, 'Unsorted').hover();
    await page.getByRole('button', { name: 'More actions for Unsorted' }).click();
    await page.getByRole('menuitem', { name: order, exact: true }).click();
  };
  await sort('A-Z');
  await expect(main.locator('.group-label').first()).toHaveText(/^Saved today/);
  await sort('Z-A');
  await expect(main.locator('.group-label').first()).toHaveText('zebra');
  await expect(main.locator('.group-label').nth(1)).toHaveText('Apple');
});
