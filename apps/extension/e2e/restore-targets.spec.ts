import type { Page, Worker } from '@playwright/test';
import { expect, listWith, onetabPage, openPages, sendWindow, SITE, storedItem, test } from './fixtures';

const windowCount = (worker: Worker) => worker.evaluate(async () => (await chrome.windows.getAll()).length);

async function withSettings(list: Page, settings: Record<string, unknown>) {
  await storedItem(list, 'put', { id: 'settings', kind: 'settings', clocks: {}, ...settings });
  await list.reload();
}

test('"Restore in a new window" sticks to the group until "Use default restore"', async ({
  context,
  worker,
  extensionId,
}) => {
  await openPages(context, ['w1', 'w2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  await withSettings(list, { restoreGroupTarget: 'current', afterRestore: 'keep' });
  await list.bringToFront();
  expect(await windowCount(worker)).toBe(1);

  const group = list.locator('.group').first();
  await group.getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Restore in a new window' }).click();
  await expect.poll(() => windowCount(worker)).toBe(2);

  await list.bringToFront();
  await group.getByRole('button', { name: 'Restore all' }).click();
  await expect.poll(() => windowCount(worker)).toBe(3);

  await group.getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Use default restore' }).click();
  await group.getByRole('button', { name: 'Restore all' }).click();
  await expect.poll(() => list.context().pages().filter((p) => p.url() === `${SITE}/w1`).length).toBe(3);
  expect(await windowCount(worker)).toBe(3);
});

test('a URL the browser refuses opens the placeholder page and stays listed', async ({ context, extensionId }) => {
  const page = await listWith(context, extensionId, []);
  await page.locator('.list-page').evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'chrome://crash | Crash page');
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });

  const opened = context.waitForEvent('page', { predicate: (p) => p.url().includes('/placeholder.html') });
  await page.getByRole('link', { name: 'Crash page' }).click();
  const placeholder = await opened;
  await expect(placeholder.getByRole('textbox', { name: 'Address' })).toHaveValue('chrome://crash');
  await expect(page.getByRole('link', { name: 'Crash page' })).toBeVisible();
});

test('with "Discard tabs on open", a restored group opens its tabs unloaded with their URLs', async ({
  context,
  worker,
  extensionId,
}) => {
  await openPages(context, ['u1', 'u2']);
  await sendWindow(worker);
  const list = await onetabPage(context, extensionId);
  await withSettings(list, { restoreGroupTarget: 'current', discardOnOpen: true });
  await list.bringToFront();

  await list.locator('.group').first().getByRole('button', { name: 'Restore all' }).click();
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.tabs.query({ discarded: true })).map((t) => t.url ?? t.pendingUrl).sort(),
      ),
    )
    .toEqual([`${SITE}/u1`, `${SITE}/u2`]);
});
