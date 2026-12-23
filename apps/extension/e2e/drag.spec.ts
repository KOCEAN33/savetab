import type { Page } from '@playwright/test';
import { drag, dragOver, drop, expect, linkRow, listWith, moveTo, newFolder, shownGroups, test, treeRow } from './fixtures';

const label = (list: Page) => list.locator('.drag-label');
const line = (list: Page) => list.locator('.float-bar[role="status"]');
const pick = async (list: Page, ...titles: string[]) => {
  for (const t of titles) await list.getByRole('checkbox', { name: `Select ${t}`, exact: true }).check();
};
const lockGroup = async (list: Page, n: number) => {
  await list.locator('main .group').nth(n).getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Lock this tab group' }).click();
};

test('links picked in two groups land between two links in list order, and one undo puts all back', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C'], ['D', 'E']]);
  await pick(list, 'C', 'A');
  await dragOver(list, linkRow(list, 'C'), linkRow(list, 'E'), 0.25);
  await expect(label(list)).toContainText('2 links, from 2 groups');
  await expect(label(list)).toContainText('Move to Unsorted');
  await expect(linkRow(list, 'E')).toHaveAttribute('data-drop', 'before');
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'D A C E']);
  await expect(line(list)).toContainText('Moved 2 links to Unsorted.');
  await expect(list.getByRole('toolbar', { name: 'Selection' })).toHaveCount(0);
  await line(list).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C', 'D E']);
  await expect(line(list)).toHaveCount(0);
});

test('nothing in the list moves during a drag, and the source dims', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B', 'C'], ['D']]);
  const boxes = () => list.locator('main .tab, main .group').evaluateAll((all) => all.map((e) => JSON.stringify(e.getBoundingClientRect())));
  const before = await boxes();
  await dragOver(list, linkRow(list, 'A'), linkRow(list, 'C'), 0.75);
  await expect(linkRow(list, 'C')).toHaveAttribute('data-drop', 'after');
  await expect(linkRow(list, 'A')).toHaveCSS('opacity', '0.5');
  expect(await boxes()).toEqual(before);
  await moveTo(list, linkRow(list, 'D'), 0.75);
  await expect(linkRow(list, 'C')).not.toHaveAttribute('data-drop');
  expect(await boxes()).toEqual(before);
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['B C', 'D A']);
});

test('an unselected link drags alone and drops the selection', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B', 'C'], ['D']]);
  await pick(list, 'A', 'B');
  await drag(list, linkRow(list, 'C'), linkRow(list, 'D'), 0.75);
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'D C']);
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
});

for (const where of ['Unsorted', 'Dev'] as const) {
  test(`links dropped on empty space of ${where} make a group at the place of the drop`, async ({ context, extensionId }) => {
    const list = await listWith(context, extensionId, [['A', 'B'], ['C', 'D']]);
    const place = where === 'Dev' ? 'the folder Dev' : 'Unsorted';
    if (where === 'Dev') {
      await newFolder(list, 'Dev');
      await treeRow(list, 'Unsorted').locator('.tree-name').click();
      await drag(list, list.locator('.group-head').first(), treeRow(list, 'Dev'));
      await expect(list.locator('main .group')).toHaveCount(1);
      await drag(list, list.locator('.group-head').first(), treeRow(list, 'Dev'));
      await treeRow(list, 'Dev').locator('.tree-name').click();
    }
    await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C D']);

    await dragOver(list, linkRow(list, 'A'), list.locator('.list-end'));
    await expect(list.locator('.list-end')).toHaveAttribute('data-drop', 'into');
    await expect(label(list)).toContainText(`Make a new group in ${place}`);
    await drop(list);
    await expect.poll(() => shownGroups(list)).toEqual(['B', 'C D', 'A']);
    await expect(list.locator('.group-label').last()).toHaveText(/^Made today \d\d:\d\d, 1 link$/);
    await line(list).getByRole('button', { name: 'Name it' }).click();
    await list.getByRole('textbox', { name: 'Group name' }).fill('Later');
    await list.keyboard.press('Enter');
    await expect(list.locator('.group-label').last()).toHaveText('Later');

    // The gap between two panels is 16px high.
    const second = (await list.locator('main .group').nth(1).boundingBox())!;
    const d = (await linkRow(list, 'D').boundingBox())!;
    await list.mouse.move(d.x + 60, d.y + d.height / 2);
    await list.mouse.down();
    await list.mouse.move(second.x + 100, second.y - 8, { steps: 3 });
    await drop(list);
    await expect.poll(() => shownGroups(list)).toEqual(['B', 'D', 'C', 'A']);
    await line(list).getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => shownGroups(list)).toEqual(['B', 'C D', 'A']);
  });
}

test('links dropped on the empty space of a single group page join that group', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B']]);
  await newFolder(list, 'Dev');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  await drag(list, list.locator('.group-head'), treeRow(list, 'Dev'));
  await treeRow(list, 'A and 1 more').locator('.tree-name').click();
  await expect(list.locator('main .group')).toHaveCount(1);
  await expect(list.locator('.list-end')).toHaveCount(0);
  const panel = (await list.locator('main .group').boundingBox())!;
  const a = (await linkRow(list, 'A').boundingBox())!;
  await list.mouse.move(a.x + 60, a.y + a.height / 2);
  await list.mouse.down();
  await list.mouse.move(panel.x + 100, panel.y + panel.height + 150, { steps: 3 });
  await expect(label(list)).toContainText('Move to the group A and 1 more');
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['B A']);
});

test('links of a locked group stay behind, and a locked group takes and gives nothing', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C', 'D'], ['E']]);
  await lockGroup(list, 1);
  await pick(list, 'A', 'C', 'D');
  await dragOver(list, linkRow(list, 'A'), linkRow(list, 'E'), 0.75);
  await expect(label(list)).toContainText('2 locked links stay');
  await moveTo(list, linkRow(list, 'C'));
  await expect(label(list)).toContainText("Can't drop on a locked group");
  await moveTo(list, linkRow(list, 'E'), 0.75);
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'C D', 'E A']);
  await expect(line(list)).toContainText('2 links of a locked group stayed.');

  await drag(list, linkRow(list, 'C'), linkRow(list, 'E'));
  await expect(line(list)).toHaveText("A locked group can't be moved.");
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'C D', 'E A']);
});

test('Escape cancels a drag, and Alt switches it to a copy while it is held', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C']]);
  await dragOver(list, linkRow(list, 'A'), linkRow(list, 'C'), 0.75);
  await list.keyboard.press('Escape');
  await expect(label(list)).toHaveCount(0);
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C']);
  await expect(line(list)).not.toContainText('Moved');

  await dragOver(list, linkRow(list, 'A'), linkRow(list, 'C'), 0.75);
  await expect(label(list)).toContainText('Move to');
  await list.keyboard.down('Alt');
  await expect(label(list)).toContainText('Copy to');
  await list.keyboard.up('Alt');
  await expect(label(list)).toContainText('Move to');
  await list.keyboard.down('Alt');
  await drop(list);
  await list.keyboard.up('Alt');
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C A']);
  await line(list).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => shownGroups(list)).toEqual(['A B', 'C']);
});

test('the target follows a scroll under a still pointer', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [Array.from({ length: 40 }, (_, i) => `L${i + 10}`)]);
  await dragOver(list, linkRow(list, 'L10'), linkRow(list, 'L16'), 0.75);
  await expect(linkRow(list, 'L16')).toHaveAttribute('data-drop', 'after');
  // Four rows of 40px.
  await list.mouse.wheel(0, 160);
  await expect(linkRow(list, 'L20')).toHaveAttribute('data-drop', 'after');
  await drop(list);
  await expect.poll(async () => (await shownGroups(list))[0]).toContain('L20 L10 L21');
});

test('groups picked by Ctrl/Cmd-click on their titles move together', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A'], ['B'], ['C']]);
  await newFolder(list, 'Dev');
  await treeRow(list, 'Unsorted').locator('.tree-name').click();
  const labels = list.locator('.group-label');
  await labels.nth(0).click({ modifiers: ['ControlOrMeta'] });
  await labels.nth(2).click({ modifiers: ['ControlOrMeta'] });
  await dragOver(list, labels.nth(0), treeRow(list, 'Dev'));
  await expect(label(list)).toContainText('2 groups');
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['B']);
  await treeRow(list, 'Dev').locator('.tree-name').click();
  await expect.poll(() => shownGroups(list)).toEqual(['A', 'C']);
});

test('a group reorders by its title, and the line shows between the panels', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A'], ['B'], ['C']]);
  const groups = list.locator('main .group');
  await dragOver(list, list.locator('.group-label').first(), groups.nth(1), 0.8);
  await expect(groups.nth(1)).toHaveAttribute('data-drop', 'after');
  await drop(list);
  await expect.poll(() => shownGroups(list)).toEqual(['B', 'A', 'C']);
});

test('a dropped link holds the held tone, then fades to rest', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C']]);
  await drag(list, linkRow(list, 'A'), linkRow(list, 'C'), 0.75);
  await expect(linkRow(list, 'A')).toHaveClass(/landed/);
  await expect(linkRow(list, 'C')).not.toHaveClass(/landed/);
  await expect(linkRow(list, 'A')).not.toHaveClass(/landed/);
});
