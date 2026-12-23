import { expect, linkRow, listWith, SITE, test } from './fixtures';

test('Move to trash in the group menu trashes the group, and Undo brings it back', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C']]);
  await list.locator('main .group').first().getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Move to trash' }).click();
  await expect(list.locator('main .tab-link')).toHaveText(['C']);
  const trash = list.locator('.tree-row').filter({ hasText: 'Trash' }).locator('.meta');
  await expect(trash).toHaveText('1');
  await list.locator('.float-bar').getByRole('button', { name: 'Undo' }).click();
  await expect(list.locator('main .tab-link')).toHaveText(['A', 'B', 'C']);
  await expect(trash).toHaveText('0');
});

test('an imported link shows its site favicon, and a site without one shows none', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, []);
  await list.locator('.list-page').evaluate((el, site) => {
    const data = new DataTransfer();
    data.setData('text/html', `<a href="${site}/some/page">Found</a> <a href="https://nothing.invalid/">None</a>`);
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, SITE);
  const icon = linkRow(list, 'Found').locator('img');
  await expect(icon).toHaveAttribute('src', `${SITE}/favicon.ico`);
  await expect.poll(() => icon.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await expect(linkRow(list, 'None').locator('img')).toHaveCount(0);
});

test('a rectangle dragged from empty space selects links across groups, and Shift adds to them', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B'], ['C', 'D'], ['E']]);
  const draw = async (from: string, to: string) => {
    const a = (await linkRow(list, from).boundingBox())!;
    const b = (await linkRow(list, to).boundingBox())!;
    await list.mouse.move(a.x - 20, a.y + a.height / 2);
    await list.mouse.down();
    await list.mouse.move(b.x + 100, b.y + b.height / 2, { steps: 4 });
  };
  const bar = list.getByRole('toolbar', { name: 'Selection' });
  await draw('B', 'C');
  await list.mouse.up();
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await expect(bar).toContainText('2 selected, from 2 groups');

  await list.keyboard.down('Shift');
  await draw('E', 'E');
  await list.mouse.up();
  await list.keyboard.up('Shift');
  await expect(bar).toContainText('3 selected, from 3 groups');

  await draw('A', 'A');
  await expect(bar).toContainText('1 selected');
  await list.keyboard.press('Escape');
  await expect(bar).toContainText('3 selected, from 3 groups');
  await list.mouse.up();

  await list.mouse.click(5, 300);
  await expect(bar).toHaveCount(0);
  await expect(list.locator('main .tab-link')).toHaveText(['A', 'B', 'C', 'D', 'E']);
});

test('the favicon is the checkbox of its row', async ({ context, extensionId }) => {
  const list = await listWith(context, extensionId, [['A', 'B']]);
  const icon = (await linkRow(list, 'A').locator('.row-icon').boundingBox())!;
  await list.mouse.click(icon.x + icon.width / 2, icon.y + icon.height / 2);
  await expect(list.getByRole('checkbox', { name: 'Select A' })).toBeChecked();
  await expect(list.getByRole('checkbox', { name: 'Select B' })).not.toBeChecked();
});

for (const width of [1280, 700, 390]) {
  test(`the page at ${width}px never scrolls sideways`, async ({ context, extensionId }) => {
    const list = await listWith(context, extensionId, [['A'.repeat(200), 'B'], ['C']]);
    await list.setViewportSize({ width, height: 800 });
    await list.getByRole('checkbox', { name: 'Select C' }).check();
    expect(await list.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
