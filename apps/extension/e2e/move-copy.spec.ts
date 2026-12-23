import { expect, linkRow, listWith, newFolder, shownGroups, test, treeRow } from './fixtures';

test('the Move dialog puts a group into a folder', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B']]);
  await newFolder(list, 'Archive');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();

  await list.locator('main .group').getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Move…' }).click();
  const dialog = list.getByRole('dialog', { name: 'Move to' });
  await dialog.getByRole('textbox', { name: 'Find a location' }).fill('arch');
  await expect(dialog.getByRole('button')).toHaveText(['Archive', 'Cancel']);
  await dialog.getByRole('button', { name: 'Archive' }).click();
  await expect(list.locator('main .tab-link')).toHaveCount(0);

  await treeRow(list, 'Archive').locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['A B']);
});

test('the dialog moves links into a new group of a folder, and copies them into a group', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C']]);
  await newFolder(list, 'Archive');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  const choose = async (entry: string, location: string) => {
    await linkRow(list, 'A').hover();
    await linkRow(list, 'A').getByRole('button', { name: 'More actions for A' }).click();
    await list.getByRole('menuitem', { name: entry }).click();
    await list.getByRole('dialog').getByRole('button', { name: location, exact: true }).click();
  };
  await choose('Copy…', 'Unsorted / C');
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C A']);
  await list.locator('.float-bar').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C']);
  await choose('Move…', 'a new group in Archive');
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'C']);
  await treeRow(list, 'Archive').locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['A']);
});
