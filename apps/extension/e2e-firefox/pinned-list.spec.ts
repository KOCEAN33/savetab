import { evaluate, expect, EXT, EXTENSION, onetabPage, openPages, test, type Firefox } from './fixtures';

/** Open the list in a pinned tab of the site window, beside a site tab. */
async function pinList(ff: Firefox, hash = ''): Promise<void> {
  await openPages(ff, ['1']);
  await ff.driver.switchTo().newWindow('tab');
  await ff.driver.get(`${EXT}/onetab.html${hash}`);
  await ff.driver.executeAsyncScript(`
    const done = arguments[0];
    browser.tabs.getCurrent().then((t) => browser.tabs.update(t.id, { pinned: true })).then(() => done(), done);
  `);
}

/** The tab the driver is on, as the extension sees it. */
function currentTab({ driver }: Firefox): Promise<{ pinned: boolean; windowId: number; url: string }> {
  return driver.executeAsyncScript('browser.tabs.getCurrent().then(arguments[0])');
}

/** Wait until the record of the pinned lists, written shortly after a tab changes, holds the screens `hashes`. */
async function recorded(ff: Firefox, hashes: string[]): Promise<void> {
  const urls = () =>
    evaluate(ff, async () => {
      const { pinnedLists = [] } = await browser.storage.local.get('pinnedLists');
      return (pinnedLists as { url: string }[]).map((p) => p.url);
    });
  await expect.poll(urls).toEqual(hashes.map((h) => `${EXT}/onetab.html${h}`));
}

test('a pinned list comes back pinned, in its window and on its screen, after an update', async ({ ff }) => {
  await pinList(ff, '#trash');
  const before = await currentTab(ff);
  await recorded(ff, ['#trash']);
  await ff.driver.switchTo().window(ff.siteWindow);

  // Firefox takes a second install of the same add-on as an update, and closes its pages.
  await ff.driver.installAddon(EXTENSION, true);

  await onetabPage(ff);
  expect(await currentTab(ff)).toMatchObject({ pinned: true, windowId: before.windowId, url: `${EXT}/onetab.html#trash` });
});

test('a list closed by the user stays closed after an update', async ({ ff }) => {
  await pinList(ff, '#trash');
  const closed = await ff.driver.getWindowHandle();
  await pinList(ff, '#settings');
  await recorded(ff, ['#trash', '#settings']);
  await ff.driver.switchTo().window(closed);
  await ff.driver.close();
  await ff.driver.switchTo().window(ff.siteWindow);
  await recorded(ff, ['#settings']);

  await ff.driver.installAddon(EXTENSION, true);

  // Lists reopen in the order of their tabs, so the closed one would be back before the other.
  await onetabPage(ff);
  expect(await currentTab(ff)).toMatchObject({ url: `${EXT}/onetab.html#settings` });
  expect(await ff.driver.getAllWindowHandles()).toHaveLength(2);
});
