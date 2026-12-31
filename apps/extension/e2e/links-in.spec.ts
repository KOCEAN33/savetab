import { expect, newFolder, test, treeRow } from './fixtures';

test('a rich text paste on the import page becomes "URL | Title" lines', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#io`);
  const box = page.getByRole('textbox', { name: 'Links to import' });
  await box.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/html', '<p>Read <a href="https://a.example/">Alpha  post</a> and <a href="https://b.example/x">Beta</a></p>');
    data.setData('text/plain', 'Read Alpha post and Beta');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(box).toHaveValue('https://a.example/ | Alpha post\nhttps://b.example/x | Beta');
});

test('an import lands in the chosen folder, and an export holds only the chosen place', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html`);
  await newFolder(page, 'Work');
  await page.goto(`chrome-extension://${extensionId}/onetab.html#io`);
  const box = page.getByRole('textbox', { name: 'Links to import' });
  const add = async (text: string, to: string) => {
    await box.fill(text);
    await page.getByLabel('Import to').selectOption(to);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(box).toHaveValue('');
  };
  await add('https://a.example/ | A', 'Unsorted');
  await add('https://b.example/ | B\n\nhttps://c.example/ | C', 'Work');

  const exported = page.getByRole('textbox', { name: 'Exported links' });
  const from = page.getByLabel('Export from');
  await from.selectOption('Unsorted');
  await expect(exported).toHaveValue('https://a.example/ | A\n');
  await from.selectOption('Work');
  await expect(exported).toHaveValue('https://b.example/ | B\n\nhttps://c.example/ | C\n');
  await from.selectOption('Work / C');
  await expect(exported).toHaveValue('https://c.example/ | C\n');

  // A folder trashed on another page gives way to the whole list and to "Unsorted".
  await from.selectOption('Work');
  const other = await context.newPage();
  await other.goto(`chrome-extension://${extensionId}/onetab.html`);
  await treeRow(other, 'Work').locator('.tree-name').click();
  await other.getByRole('button', { name: 'More actions for Work' }).click();
  await other.getByRole('menuitem', { name: 'Move to trash' }).click();
  await expect(exported).toHaveValue('https://a.example/ | A\n');
  await box.fill('https://d.example/ | D');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(exported).toHaveValue('https://d.example/ | D\n\nhttps://a.example/ | A\n');
});

test('a chosen bookmark folder imports with its sub-folders as top-level "Parent / Child" folders', async ({
  context,
  worker,
  extensionId,
}) => {
  await worker.evaluate(async () => {
    const dev = await chrome.bookmarks.create({ parentId: '1', title: 'Dev' });
    await chrome.bookmarks.create({ parentId: dev.id, title: 'WXT', url: 'https://wxt.dev/' });
    await chrome.bookmarks.create({ parentId: dev.id, title: 'Svelte', url: 'https://svelte.dev/' });
    const go = await chrome.bookmarks.create({ parentId: dev.id, title: 'Go' });
    await chrome.bookmarks.create({ parentId: go.id, title: 'Go tour', url: 'https://go.dev/tour/' });
  });
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#io`);
  await page.getByRole('button', { name: 'From bookmarks' }).click();
  await page.getByRole('checkbox', { name: 'Go' }).check();
  await page.getByRole('checkbox', { name: 'Dev' }).check();
  await expect(page.getByRole('checkbox', { name: 'Go' })).toBeDisabled();
  await page.getByRole('button', { name: 'Import chosen folders' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Imported 1 folder.' })).toBeVisible();

  await page.goto(`chrome-extension://${extensionId}/onetab.html`);
  const tree = page.getByRole('navigation', { name: 'Folders and groups' });
  await tree.getByRole('button', { name: 'Dev', exact: true }).click();
  await expect(page.locator('.tab-link')).toHaveText(['WXT', 'Svelte']);
  await tree.getByRole('button', { name: 'Dev / Go' }).click();
  await expect(page.locator('.tab-link')).toHaveText(['Go tour']);
  await expect(page.locator('.tree-folder')).toHaveCount(2);
});

test('a refused import permission is said in words and imports nothing', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/onetab.html#io`);
  await expect(page.getByRole('button', { name: 'From bookmarks' })).toBeVisible();
  // The browser's permission prompt cannot be clicked, so its answer is set here.
  await page.evaluate(() => {
    chrome.permissions.request = () => Promise.resolve(false);
  });
  const status = page.getByRole('status');

  await page.getByRole('button', { name: 'From bookmarks' }).click();
  await expect(status).toHaveText('Bookmarks were not imported: the permission was not granted.');
  await expect(page.getByRole('button', { name: 'Import chosen folders' })).toHaveCount(0);

  await page.getByRole('button', { name: 'From reading list' }).click();
  await expect(status).toHaveText('The reading list was not imported: the permission was not granted.');
  await expect(page.getByRole('textbox', { name: 'Exported links' })).toHaveValue('');
});

test('links dropped on the list page become a new group', async ({ context, extensionId }) => {
  const list = await context.newPage();
  await list.goto(`chrome-extension://${extensionId}/onetab.html`);
  await list.locator('main > *').first().evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/uri-list', 'https://drop.example/a\r\nhttps://drop.example/b');
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await expect(list.locator('.tab-link')).toHaveText(['https://drop.example/a', 'https://drop.example/b']);
});
