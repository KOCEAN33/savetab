import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, openPages, sendWindow, test } from './fixtures';

const open = async (page: Page, extensionId: string) => {
  await page.goto(`chrome-extension://${extensionId}/onetab.html#settings`);
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
};

// The names and the split are the wireframe's: six in view, thirteen behind the disclosure.
const IN_VIEW = [
  'When you click the toolbar icon',
  'Restored links in the list',
  'Where a group opens',
  'Sites not to save',
  'Theme',
  'Language',
];
const MORE = [
  'Save pinned tabs too',
  'Skip pages of browser extensions',
  'Skip links already saved',
  'Update the title when a link is saved again',
  'Open the list after saving',
  'Go to the tab when a link opens',
  'Load tabs later when restoring a group',
  "When you click a group's name",
  'Address beside a link',
  'Format of copied links',
  'Open the list when the browser starts',
  'When the list is already open',
  'Right-click menu on web pages',
];
/** The settings of `DeviceSettings`, which never sync. */
const THIS_DEVICE = [
  'When you click the toolbar icon',
  'Theme',
  'Language',
  'Skip pages of browser extensions',
  'Open the list after saving',
  'Open the list when the browser starts',
  'When the list is already open',
  'Right-click menu on web pages',
];

test('six settings are in view and thirteen more open, and the ones of this device say so', async ({ page, extensionId }) => {
  await open(page, extensionId);
  const row = (name: string) => page.locator('.setting', { hasText: name });
  for (const name of IN_VIEW) await expect(row(name)).toBeVisible();
  for (const name of MORE) await expect(row(name)).toBeHidden();

  await page.getByText('13 more settings').click();
  for (const name of MORE) await expect(row(name)).toBeVisible();
  for (const name of [...IN_VIEW, ...MORE]) {
    await expect(row(name).getByText('This device', { exact: true })).toHaveCount(THIS_DEVICE.includes(name) ? 1 : 0);
  }
});

test('a select and a checkbox apply at once and survive a reload', async ({ page, extensionId }) => {
  await open(page, extensionId);
  await page.getByText('13 more settings').click();
  await page.getByLabel('Where a group opens').selectOption('This window');
  await page.getByLabel('Save pinned tabs too').check();
  await page.getByLabel('Skip pages of browser extensions').check();
  await page.getByLabel('Open the list after saving').uncheck();

  await page.reload();
  await page.getByText('13 more settings').click();
  await expect(page.getByLabel('Where a group opens')).toHaveValue('current');
  await expect(page.getByLabel('Save pinned tabs too')).toBeChecked();
  await expect(page.getByLabel('Skip pages of browser extensions')).toBeChecked();
  await expect(page.getByLabel('Open the list after saving')).not.toBeChecked();
});

test('a site added in place is not saved, and is saved again once removed', async ({
  context,
  worker,
  page,
  extensionId,
}) => {
  await open(page, extensionId);
  await page.getByRole('button', { name: 'Sites not to save: Edit' }).click();
  await page.getByLabel('Host to exclude').fill('127.0.0.1');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('listitem')).toHaveText([/^127\.0\.0\.1/]);

  await openPages(context, ['kept-open']);
  await sendWindow(worker);
  const stored = () =>
    worker.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const db = indexedDB.open('savetab');
          db.onsuccess = () => {
            const all = db.result.transaction('items').objectStore('items').getAll();
            all.onsuccess = () => resolve(all.result.filter((r) => r.kind === 'tab').length);
          };
        }),
    );
  expect(await stored()).toBe(0);

  await page.getByRole('button', { name: '127.0.0.1: Remove' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(0);
  await openPages(context, ['now-saved']);
  await sendWindow(worker);
  await expect.poll(stored).toBeGreaterThan(0);
});

test('an extension page is saved unless the setting skips it, and then stays open', async ({ context, worker, extensionId }) => {
  const FOREIGN = `chrome-extension://${'a'.repeat(32)}/page.html`;
  const foreignTabs = () => worker.evaluate(async (url) => (await chrome.tabs.query({})).filter((t) => t.url === url).length, FOREIGN);
  const openForeign = async () => {
    await worker.evaluate((url) => chrome.tabs.create({ url, active: false }), FOREIGN);
    await expect.poll(foreignTabs).toBe(1);
  };
  await openForeign();
  await openPages(context, ['first']);
  await sendWindow(worker);
  await expect.poll(foreignTabs).toBe(0);

  const page = await context.newPage();
  await open(page, extensionId);
  await page.getByText('13 more settings').click();
  await page.getByLabel('Skip pages of browser extensions').check();
  await openForeign();
  const last = await openPages(context, ['second']);
  const closed = last.waitForEvent('close');
  await sendWindow(worker);
  await closed;
  expect(await foreignTabs()).toBe(1);
});

// Heading, words, and action of each stored state, from docs/specs/ui-constraints.md and the plan.
const STATES = [
  { name: 'a server that answered with an error', status: { error: 'failed', status: 503 }, heading: 'Not syncing', text: 'error 503', action: 'Retry now' },
  { name: 'a server out of reach', status: { error: 'unreachable' }, heading: 'Not syncing', text: 'Changes stay on this device', action: 'Retry now' },
  { name: 'a clock ahead', status: { error: 'clockAhead' }, heading: 'Uploads on hold', text: 'Set the clock right', action: 'Retry now' },
  { name: 'a signed-out device', status: { error: 'signedOut' }, heading: 'Signed out', text: 'signed this device out', action: 'Sign in again' },
  { name: 'a reset elsewhere', status: { error: 'rejoin' }, heading: 'Enter the new passphrase', text: 'reset on another device', action: 'Turn sync back on' },
  { name: 'changes that did not open', status: {}, skipped: [4, 9], heading: '2 changes unreadable', text: 'nothing is lost there', action: null },
];
/** Never answers, so a cycle the background starts by itself ends in no status that replaces the stored one. */
const silent = createServer(() => {}).listen(0, '127.0.0.1');
silent.unref();

for (const state of STATES) {
  test(`the first card tells ${state.name} and its action`, async ({ page, extensionId }) => {
    await open(page, extensionId);
    const card = page.getByRole('region', { name: 'Sync' });
    const put = (rows: { key: string; value: unknown }[]) =>
      page.evaluate(
        (entries) =>
          new Promise<void>((resolve) => {
            const db = indexedDB.open('savetab');
            db.onsuccess = () => {
              const tx = db.result.transaction(['meta', 'outbox'], 'readwrite');
              tx.objectStore('outbox').clear();
              for (const row of entries) tx.objectStore('meta').put(row);
              tx.oncomplete = () => resolve();
            };
          }),
        rows,
      );
    const serverUrl = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
    const account = { serverUrl, userId: 'u', deviceId: 'd', accessToken: 'a', refreshToken: 'r', keyGeneration: 1 };
    await put([
      { key: 'sync', value: { ...account, accountKey: new Uint8Array(32) } },
      { key: 'syncStatus', value: { at: 1_700_000_000_000, ...state.status } },
      { key: 'syncedAt', value: 1_700_000_000_000 },
      { key: 'skippedOps', value: state.skipped ?? [] },
    ]);
    // A write past Dexie does not reach its live queries.
    await page.reload();
    await expect(card.getByRole('heading', { name: state.heading })).toBeVisible();
    await expect(card).toContainText(state.text);
    if (state.action) await expect(card.getByRole('button', { name: state.action })).toBeVisible();
    else await expect(card.getByRole('button')).toHaveCount(0);
  });
}
