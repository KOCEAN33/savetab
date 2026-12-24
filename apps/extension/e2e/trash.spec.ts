import { expect, linkRow, listWith, shownGroups, test } from './fixtures';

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

test('a selection of links and groups moves back at once, and Undo returns it to the trash', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C', 'D'], ['E']]);
  await linkRow(list, 'A').hover();
  await list.getByRole('button', { name: 'Delete A' }).click();
  await expect(linkRow(list, 'A')).toHaveCount(0);
  await list.locator('main .group').filter({ hasText: 'C' }).getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Move to trash' }).click();
  await linkRow(list, 'E').hover();
  await list.getByRole('button', { name: 'Delete E' }).click();
  await expect.poll(() => shownGroups(list)).toEqual(['B']);

  await list.locator('.tree-row').filter({ hasText: 'Trash' }).locator('.tree-name').click();
  const trash = list.getByRole('region', { name: 'Trash' });
  const bar = list.getByRole('toolbar', { name: 'Selection' });
  await trash.getByRole('checkbox', { name: 'Select A' }).check();
  await trash.getByRole('checkbox', { name: 'Select C' }).check();
  await expect(bar).toContainText('2 selected');
  await bar.getByRole('button', { name: 'Move back' }).click();
  await expect(bar).toHaveCount(0);
  await expect(trash.getByRole('checkbox', { name: 'Select A' })).toHaveCount(0);
  await expect(trash.getByRole('checkbox', { name: 'Select C' })).toHaveCount(0);
  const left = await trash.getByRole('listitem').count();

  await expect(list.locator('.float-bar')).toContainText('2 items moved back.');
  await list.getByRole('button', { name: 'Undo' }).click();
  await expect(trash.getByRole('listitem')).toHaveCount(left + 2);

  await trash.getByRole('button', { name: 'Select all' }).click();
  await bar.getByRole('button', { name: 'Move back' }).click();
  await expect(trash).toContainText('Trash is empty.');
  await list.locator('.tree-row').filter({ hasText: 'Unsorted' }).locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C D', 'E']);
});

test('the trash selects as the list does: Shift-click, the right-click menu, and Escape', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B', 'C', 'D', 'E']]);
  for (const name of ['A', 'B', 'C', 'D']) {
    await linkRow(list, name).hover();
    await list.getByRole('button', { name: `Delete ${name}` }).click();
    await expect(linkRow(list, name)).toHaveCount(0);
  }
  await list.goto(`chrome-extension://${extensionId}/onetab.html#trash`);
  const box = (name: string) => list.getByRole('checkbox', { name: `Select ${name}` });
  const checked = list.getByRole('checkbox', { name: /^Select/, checked: true });

  // The latest deletion comes first: D, C, B, A.
  await box('D').click();
  await box('B').click({ modifiers: ['Shift'] });
  await expect(checked).toHaveCount(3);
  await expect(box('A')).not.toBeChecked();

  await list.keyboard.press('Escape');
  await expect(checked).toHaveCount(0);

  await box('B').click({ button: 'right' });
  await list.getByRole('menuitem', { name: 'Select all except this' }).click();
  await expect(checked).toHaveCount(3);
  await expect(box('B')).not.toBeChecked();
});
