import { expect, onetabPage, openPages, openUrls, sendWindow, SITE, test, treeRow } from './fixtures';

test('stores a window of 5 tabs as one group and closes them', async ({ context, worker, extensionId }) => {
  await openPages(context, ['1', '2', '3', '4', '5']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);

  await expect(treeRow(list, 'Unsorted').locator('.meta')).toHaveText('5');
  await expect(list.locator('main .group-label')).toHaveText(/^Saved today \d\d:\d\d, 5 links$/);
  await expect(list.locator('.tab-link')).toHaveText(['Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5']);
  expect(openUrls(context)).toEqual([]);
});

test('tabs stored while settings are open show in a list of their own', async ({ context, worker, extensionId }) => {
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${extensionId}/onetab.html#settings`);
  await openPages(context, ['1', '2']);
  const opened = context.waitForEvent('page');
  await sendWindow(worker);
  const list = await opened;

  await expect(list.locator('.tab-link')).toHaveText(['Page 1', 'Page 2']);
  expect(settings.url()).toContain('#settings');
});

test('keeps pinned tabs open and out of the list', async ({ context, worker, extensionId }) => {
  await openPages(context, ['pinned', 'a', 'b']);
  await worker.evaluate(async (site) => {
    const [t] = await chrome.tabs.query({ url: `${site}/pinned` });
    await chrome.tabs.update(t!.id!, { pinned: true });
  }, SITE);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);

  await expect(list.locator('.tab-link')).toHaveText(['Page a', 'Page b']);
  expect(openUrls(context)).toEqual([`${SITE}/pinned`]);
});

test('restoring a tab removes it, a middle click keeps it, Restore all empties the group', async ({
  context,
  worker,
  extensionId,
}) => {
  await openPages(context, ['1', '2', '3']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  await expect(list.locator('.tab-link')).toHaveCount(3);

  await list.getByRole('link', { name: 'Page 1' }).click();
  await expect.poll(() => openUrls(context)).toEqual([`${SITE}/1`]);
  await list.bringToFront();
  await expect(list.locator('.tab-link')).toHaveText(['Page 2', 'Page 3']);

  await list.getByRole('link', { name: 'Page 2' }).click({ button: 'middle' });
  await expect.poll(() => openUrls(context).sort()).toEqual([`${SITE}/1`, `${SITE}/2`]);
  await expect(list.locator('.tab-link')).toHaveText(['Page 2', 'Page 3']);

  await list.getByRole('button', { name: 'Restore all' }).click();
  await expect.poll(() => openUrls(context).sort()).toEqual([`${SITE}/1`, `${SITE}/2`, `${SITE}/2`, `${SITE}/3`]);
  await expect(list.locator('main .group')).toHaveCount(0);
});

test('a locked group keeps restored tabs and hides delete', async ({ context, worker, extensionId }) => {
  await openPages(context, ['x', 'y']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);

  await list.getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Lock this tab group' }).click();
  await list.getByRole('button', { name: 'More…' }).click();
  await expect(list.getByRole('menuitem', { name: 'Unlock this tab group' })).toBeVisible();
  await expect(list.getByRole('menuitem', { name: 'Move to trash' })).toHaveCount(0);
  await list.keyboard.press('Escape');

  await list.getByRole('link', { name: 'Page x' }).click();
  await expect.poll(() => openUrls(context)).toEqual([`${SITE}/x`]);
  await list.bringToFront();
  await expect(list.locator('.tab-link')).toHaveText(['Page x', 'Page y']);
  await expect(list.locator('.tab-delete')).toHaveCount(0);
});

test('renames a group by clicking its label', async ({ context, worker, extensionId }) => {
  await openPages(context, ['r1', 'r2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);

  await list.locator('.group-label').click();
  await list.locator('.group-title-input').fill('Reading');
  await list.keyboard.press('Enter');
  await expect(list.getByRole('main').getByRole('button', { name: 'Reading', exact: true })).toBeVisible();
});

test('imports "URL | Title" text and exports it back', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#io`);
  const text = 'https://a.example/ | A\nhttps://b.example/\n\nhttps://c.example/ | C\n';
  await page.getByRole('textbox', { name: 'Links to import' }).fill(text);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('status').first()).toHaveText('Imported 3 tabs in 2 groups.');
  await expect(page.getByRole('textbox', { name: 'Exported links' })).toHaveValue(text);

  await page.evaluate(() => {
    navigator.clipboard.writeText = async (s) => void (document.body.dataset.copied = s);
  });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied', text);
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
});

test('Remove duplicates keeps one copy of each URL across the whole list', async ({ context, worker, extensionId }) => {
  await openPages(context, ['u1', 'u2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  await openPages(context, ['u1']);
  await sendWindow(worker);
  await list.bringToFront();
  await expect(list.locator('.tab-link')).toHaveText(['Page u1', 'Page u1', 'Page u2']);

  await treeRow(list, 'Unsorted').hover();
  await list.getByRole('button', { name: 'More actions for Unsorted' }).click();
  await list.getByRole('menuitem', { name: 'Remove duplicates' }).click();
  await expect(list.locator('.tab-link')).toHaveText(['Page u1', 'Page u2']);
  await expect(list.locator('.float-bar')).toContainText('Moved 1 duplicate to trash.');
});
