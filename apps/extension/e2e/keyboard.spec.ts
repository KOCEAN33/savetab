import { expect, linkRow, listWith, newFolder, onetabPage, openPages, openUrls, sendWindow, shownGroups, SITE, test, treeRow } from './fixtures';

test('keys move between rows, fold a group, and open a link', async ({ context, worker, extensionId }) => {
  await openPages(context, ['k1', 'k2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  const main = list.getByRole('main');
  const head = main.locator('.group-head');

  await head.focus();
  await list.keyboard.press('ArrowLeft');
  await expect(main.locator('.tab-link')).toHaveCount(0);
  await expect(head.locator('.group-label')).toHaveText('Page k1 and 1 more');
  await list.keyboard.press('ArrowRight');
  await expect(main.locator('.tab-link')).toHaveCount(2);
  await expect(head.locator('.group-label')).toHaveText(/^Saved today \d\d:\d\d, 2 links$/);

  await list.keyboard.press('ArrowDown');
  await list.keyboard.press('ArrowDown');
  await expect(main.locator('li.tab').nth(1)).toBeFocused();
  await list.keyboard.press('ArrowUp');
  await expect(main.locator('li.tab').nth(0)).toBeFocused();
  await list.keyboard.press('ArrowLeft');
  await expect(head).toBeFocused();

  await list.keyboard.press('ArrowDown');
  await list.keyboard.press('Enter');
  await expect.poll(() => openUrls(context)).toEqual([`${SITE}/k1`]);
  await list.bringToFront();
  await expect(main.locator('.tab-link')).toHaveText(['Page k2']);

  await main.locator('li.tab').first().focus();
  await list.keyboard.press('Escape');
  await expect(main.locator('li.tab').first()).not.toBeFocused();
});

test('Alt with an arrow moves the focused link, group, or folder, and the focus stays on it', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C']]);
  await linkRow(list, 'A').focus();
  await list.keyboard.press('Alt+ArrowDown');
  await expect.poll(() => shownGroups(list)).toEqual(['B A', 'C']);
  await expect(linkRow(list, 'A')).toBeFocused();
  await list.keyboard.press('Alt+ArrowDown');
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'A C']);
  await expect(linkRow(list, 'A')).toBeFocused();
  await list.locator('.float-bar').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => shownGroups(list)).toEqual(['B A', 'C']);

  await list.locator('.group-head').nth(1).focus();
  await list.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => shownGroups(list)).toEqual(['C', 'B A']);

  await newFolder(list, 'One');
  await newFolder(list, 'Two');
  await treeRow(list, 'Two').locator('.tree-name').focus();
  await list.keyboard.press('Alt+ArrowUp');
  await expect(list.locator('.tree-folder .tree-name')).toHaveText(['Two', 'One']);
});

test('Space picks the focused link, and Escape clears the selection', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B']]);
  await linkRow(list, 'A').focus();
  await list.keyboard.press('Space');
  await list.keyboard.press('ArrowDown');
  await list.keyboard.press('Space');
  await expect(list.getByRole('toolbar', { name: 'Selection' })).toContainText('2 selected');
  await list.keyboard.press('Escape');
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
});

test('Backspace goes to the folder, / and Alt+/ focus search', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A']]);
  await newFolder(list, 'Dev');
  await treeRow(list, 'New group').locator('.tree-name').click();
  await list.getByRole('textbox', { name: 'Group name' }).fill('Inner');
  await list.keyboard.press('Enter');
  const current = list.locator('.tree [aria-current]');
  await expect(current).toHaveText('Inner');
  await list.locator('main .group-head').focus();
  await list.keyboard.press('Backspace');
  await expect(current).toHaveText('Dev');

  await list.locator('main .group-head').focus();
  await list.keyboard.press('Alt+Slash');
  await expect(list.getByRole('searchbox', { name: 'Search' })).toBeFocused();
  await list.getByRole('button', { name: /^Search options/ }).click();
  await expect(list.getByRole('combobox', { name: 'In folder' }).locator('option:checked')).toHaveText('Dev');

  await list.locator('body').click({ position: { x: 5, y: 5 } });
  await list.keyboard.press('/');
  await expect(list.getByRole('searchbox', { name: 'Search' })).toBeFocused();
});
