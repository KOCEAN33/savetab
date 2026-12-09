import { drag, expect, onetabPage, openPages, sendWindow, test } from './fixtures';

test('makes a folder, drags a group onto its chip, opens it, and returns through the All tabs chip', async ({
  context,
  worker,
  extensionId,
}) => {
  await openPages(context, ['f1', 'f2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  const main = list.getByRole('main');
  const nav = main.getByRole('navigation', { name: 'Folders' });
  const allTabs = nav.getByRole('button', { name: 'All tabs' });
  const work = nav.getByRole('button', { name: 'Work', exact: true });

  await nav.getByRole('button', { name: 'New folder' }).click();
  await list.getByRole('textbox', { name: 'Folder name' }).fill('Work');
  await list.keyboard.press('Enter');
  await expect(work).toBeVisible();
  await expect(allTabs).toHaveAttribute('aria-current', 'page');

  const group = main.locator('section[aria-label="2 tabs"]');
  await drag(list, group.getByLabel('Drag 2 tabs'), work, 4);
  await expect(main.locator('section[aria-label="2 tabs"]')).toHaveCount(0);
  await expect(main.locator('.tab-link')).toHaveCount(0);
  await expect(main.getByRole('treeitem', { name: /Work/ })).toHaveCount(0);
  await expect(list.getByRole('heading', { name: 'Total: 2 tabs' })).toBeVisible();

  await work.click();
  await expect(work).toHaveAttribute('aria-current', 'page');
  await expect(main.locator('.tab-link')).toHaveText(['Page f1', 'Page f2']);
  await expect(list.getByRole('heading', { name: 'Total: 2 tabs' })).toBeVisible();

  await allTabs.click();
  await expect(allTabs).toHaveAttribute('aria-current', 'page');
  await expect(work).toBeVisible();
  await expect(main.locator('.tab-link')).toHaveCount(0);
});

test('an open folder keeps its sibling folders in the bar', async ({ context, worker, extensionId }) => {
  await openPages(context, ['s1']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  const nav = list.getByRole('main').getByRole('navigation', { name: 'Folders' });
  for (const name of ['Work', 'Home']) {
    await nav.getByRole('button', { name: 'New folder' }).click();
    await list.getByRole('textbox', { name: 'Folder name' }).fill(name);
    await list.keyboard.press('Enter');
  }
  const work = nav.getByRole('button', { name: 'Work', exact: true });
  const home = nav.getByRole('button', { name: 'Home', exact: true });

  await work.click();
  await expect(work).toHaveAttribute('aria-current', 'page');
  await expect(home).toBeVisible();
  await home.click();
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(work).not.toHaveAttribute('aria-current', 'page');
});

test('ticked tabs dropped on a folder chip become a new group in it', async ({ context, worker, extensionId }) => {
  await openPages(context, ['k1', 'k2', 'k3']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  const main = list.getByRole('main');
  const nav = main.getByRole('navigation', { name: 'Folders' });
  const work = nav.getByRole('button', { name: 'Work', exact: true });

  await nav.getByRole('button', { name: 'New folder' }).click();
  await list.getByRole('textbox', { name: 'Folder name' }).fill('Work');
  await list.keyboard.press('Enter');
  await expect(work).toBeVisible();

  await main.locator('.tab').filter({ hasText: 'Page k1' }).hover();
  await list.getByRole('checkbox', { name: 'Select Page k1' }).check();
  await list.getByRole('checkbox', { name: 'Select Page k3' }).check();
  await drag(list, main.getByRole('link', { name: 'Page k1' }), work);
  await expect(main.locator('.tab-link')).toHaveText(['Page k2']);

  await work.click();
  await expect(main.locator('.group')).toHaveCount(1);
  await expect(main.locator('.tab-link')).toHaveText(['Page k1', 'Page k3']);
});
