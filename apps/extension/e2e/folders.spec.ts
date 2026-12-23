import { drag, dragOver, drop, expect, linkRow, listWith, newFolder, shownGroups, storedItem, test, treeRow } from './fixtures';

test('makes a folder, drags a group onto it, opens it, and returns through Unsorted', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B']]);
  await newFolder(list, 'Work');
  await expect(list.getByRole('button', { name: 'Folder: Work' })).toBeVisible();
  const unsorted = treeRow(list, 'Unsorted');
  await unsorted.locator('.tree-name').click();
  await expect(unsorted.locator('.meta')).toHaveText('2');

  await drag(list, list.locator('.group-head'), treeRow(list, 'Work'));
  await expect(list.locator('.float-bar')).toContainText('Moved 1 group to the folder Work.');
  await expect(list.locator('.float-bar').getByRole('button', { name: 'Name it' })).toBeVisible();
  await expect(list.locator('main .tab-link')).toHaveCount(0);
  await expect(unsorted.locator('.meta')).toHaveText('0');
  await expect(treeRow(list, 'Work').locator('.meta')).toHaveText('2');
  await expect(treeRow(list, 'A and 1 more')).toBeVisible();

  await treeRow(list, 'Work').locator('.tree-name').click();
  await expect(treeRow(list, 'Work').locator('.tree-name')).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => shownGroups(list)).toEqual(['A B']);
  await unsorted.locator('.tree-name').click();
  await expect(list.locator('main .tab-link')).toHaveCount(0);
});

test('links dropped on a folder, on its "New group" row, and on Unsorted each make a group', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B', 'C', 'D']]);
  await newFolder(list, 'Work');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  await list.getByRole('checkbox', { name: 'Select A' }).check();
  await list.getByRole('checkbox', { name: 'Select C' }).check();
  await drag(list, linkRow(list, 'A'), treeRow(list, 'Work'));
  await expect(list.locator('.float-bar')).toContainText('Moved 2 links to a new group in the folder Work.');
  await expect.poll(() => shownGroups(list)).toEqual(['B D']);
  await drag(list, linkRow(list, 'B'), treeRow(list, 'New group'));
  await expect.poll(() => shownGroups(list)).toEqual(['D']);

  await treeRow(list, 'Work').locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'A C']);
  await drag(list, linkRow(list, 'C'), treeRow(list, 'Unsorted'));
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'A']);
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['C', 'D']);
});

test('holding a link over a folder and then a group opens each without ending the drag', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C']]);
  await newFolder(list, 'Work');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  await drag(list, list.locator('.group-head').nth(1), treeRow(list, 'Work'));
  await treeRow(list, 'Work').getByRole('button', { name: 'Collapse' }).click();
  await expect(treeRow(list, 'New group')).toHaveCount(0);

  await dragOver(list, linkRow(list, 'A'), treeRow(list, 'Work'));
  await expect(list.getByRole('button', { name: 'Folder: Work' })).toBeVisible();
  await expect(treeRow(list, 'New group')).toBeVisible();
  const c = (await linkRow(list, 'C').boundingBox())!;
  await list.mouse.move(c.x + 60, c.y + c.height * 0.75, { steps: 3 });
  await expect(linkRow(list, 'C')).toHaveAttribute('data-drop', 'after');
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['C A']);
});

test('a group’s place in the tree shows that group alone, and "New group" makes one to fill', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A'], ['B']]);
  await newFolder(list, 'Work');
  await treeRow(list, 'New group').locator('.tree-name').click();
  await list.getByRole('textbox', { name: 'Group name' }).fill('Reading');
  await list.keyboard.press('Enter');
  await expect(list.locator('main .group')).toHaveCount(1);
  await expect(list.locator('main')).toContainText('Drag links here');
  await expect(treeRow(list, 'Reading').locator('.tree-name')).toHaveAttribute('aria-current', 'page');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  await drag(list, linkRow(list, 'B'), treeRow(list, 'Reading'));
  await treeRow(list, 'Reading').locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['B']);
  await list.reload();
  await expect.poll(() => shownGroups(list)).toEqual(['B']);
});

test('folders reorder and never nest, and an older nested one shows as "Parent / Child" with its record as it was', async ({
  context,
  extensionId,
}) => {
  const list = await listWith(context, extensionId, [['A']]);
  await newFolder(list, 'One');
  await newFolder(list, 'Two');
  const folder = (name: string) => list.evaluate((name) => document.querySelector<HTMLElement>(`.tree-folder:has(.tree-name[title="${name}"])`)!.dataset.tree!, name);
  // What the released build stores for "Create folder within".
  const one = await storedItem(list, 'get', await folder('One'));
  const child = { ...one, id: 'nested', title: 'Child', parentId: one.id, parentKey: one.id };
  await storedItem(list, 'put', child);
  await list.reload();
  const names = list.locator('.tree-folder .tree-name');
  await expect(names).toHaveText(['One', 'One / Child', 'Two']);

  await drag(list, treeRow(list, 'Two'), treeRow(list, 'One'), 0.75);
  await expect(names).toHaveText(['One', 'One / Child', 'Two']);
  await drag(list, treeRow(list, 'Two'), treeRow(list, 'One'), 0.25);
  await expect(names).toHaveText(['Two', 'One', 'One / Child']);
  expect(await storedItem(list, 'get', 'nested')).toEqual(child);

  await treeRow(list, 'One / Child').locator('.tree-name').click();
  await expect(list.getByRole('button', { name: 'Folder: One / Child' })).toBeVisible();
  await list.locator('.folder-head').getByRole('button', { name: /^More actions/ }).click();
  await expect(list.getByRole('menuitem', { name: 'Create group within' })).toBeVisible();
  await expect(list.getByRole('menuitem', { name: /Create folder|Merge into parent/ })).toHaveCount(0);
});
