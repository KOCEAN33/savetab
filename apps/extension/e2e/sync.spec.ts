import { openPages, sendWindow } from './fixtures';
import { createAccount, expect, expectTabs, joinAccount, PASSPHRASE, test } from './sync-fixtures';
import { logIn, pushOps, snapshotSeq, unlockAccountKey } from './sync-server';

test('a tab stored in one profile shows in the other', async ({ first, second, server }) => {
  await createAccount(first, server);
  await joinAccount(second, server, 'second');

  await openPages(first.context, ['shared']);
  await sendWindow(first.worker);

  await expectTabs(second, ['Page shared']);
});

test('a device that joins uploads the tabs it already holds', async ({ first, second, server }) => {
  await openPages(second.context, ['mine']);
  await sendWindow(second.worker);
  await expect(second.list.locator('.tab-link')).toHaveText(['Page mine']);

  await createAccount(first, server);
  await joinAccount(second, server, 'second');

  await expectTabs(first, ['Page mine']);
});

test('a device that joins after a snapshot reads the list from it', async ({ first, second, server }) => {
  await createAccount(first, server);
  const third = await logIn(server, 'third');
  const { accountKey, generation } = await unlockAccountKey(third, PASSPHRASE);
  await pushOps(third, accountKey, generation, 'Page old', 5000);

  await expectTabs(first, ['Page old']);
  await expect.poll(() => snapshotSeq(third)).toBeGreaterThanOrEqual(5000);

  await joinAccount(second, server, 'second');
  await expectTabs(second, ['Page old']);
});

test('a shared group opens as a web page until sharing stops', async ({ first, server }) => {
  await createAccount(first, server);
  await openPages(first.context, ['a', 'b']);
  await sendWindow(first.worker);
  const { list, context } = first;
  await expect(list.locator('.tab-link')).toHaveText(['Page a', 'Page b']);
  const stored = await list.locator('.tab-link').evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await list.bringToFront();
  await list.getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Share as a web page' }).click();
  await expect(list.locator('.group-head .meta')).toContainText('Shared until');
  const url = await list.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(new RegExp(`^${server}/v2/shares/[0-9a-f-]{36}/view#[A-Za-z0-9_-]{43}$`));

  const shared = await context.newPage();
  await shared.goto(url);
  await expect(shared.locator('a.link')).toHaveText(['Page a', 'Page b']);
  expect(await shared.locator('a.link').evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href))).toEqual(stored);

  await list.bringToFront();
  await list.getByRole('button', { name: 'More…' }).click();
  await list.getByRole('menuitem', { name: 'Stop sharing' }).click();
  await expect(list.locator('.group-head .meta')).not.toContainText('Shared until');
  await shared.reload();
  await expect(shared.locator('p.message')).toHaveText('This shared page does not exist or has expired.');
  await expect(shared.locator('a.link')).toHaveCount(0);
});
