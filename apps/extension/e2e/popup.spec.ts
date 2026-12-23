import { expect, onetabPage, openPages, SITE, test } from './fixtures';

test('the send popup stores the ticked tabs into a named group and closes them', async ({
  context,
  worker,
  extensionId,
}) => {
  await openPages(context, ['s1']);
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await (globalThis as any).savetabTest.sendTabs('sendWindow', tab);
  });
  const list = await onetabPage(context, extensionId);
  await list.locator('.group').first().getByRole('button', { name: '1 tab', exact: true }).click();
  await list.locator('.group-title-input').fill('Later');
  await list.keyboard.press('Enter');

  await openPages(context, ['p1', 'p2', 'p3']);
  const windowId = await worker.evaluate(async () => (await chrome.windows.getLastFocused()).id);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/send.html?window=${windowId}`);

  await popup.getByRole('checkbox', { name: 'Page p2' }).uncheck();
  await popup.getByRole('radio', { name: 'Existing group' }).check();
  await popup.getByRole('searchbox', { name: 'Find a group' }).fill('Lat');
  await popup.getByRole('listbox', { name: 'Group' }).selectOption({ label: 'Later' });
  await popup.getByRole('button', { name: 'Send 2 tabs' }).click();
  await expect(popup.getByRole('status')).toHaveText('Stored 2 tabs.');

  await list.bringToFront();
  await expect(list.locator('.group').first().locator('.tab-link')).toHaveText(['Page p1', 'Page p3', 'Page s1']);
  await expect.poll(() => context.pages().map((p) => p.url()).filter((u) => u.startsWith(SITE))).toEqual([`${SITE}/p2`]);
});

test('the popup stays within 600px and scrolls its tab list, so the send button stays in view', async ({
  context,
  worker,
  extensionId,
}) => {
  await openPages(context, [...Array.from({ length: 29 }, (_, i) => `p${i}`), 'long-'.repeat(30)]);
  const windowId = await worker.evaluate(async () => (await chrome.windows.getLastFocused()).id);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 600 });
  await popup.goto(`chrome-extension://${extensionId}/send.html?window=${windowId}`);
  await expect(popup.getByRole('checkbox', { name: 'Page p0', exact: true })).toBeVisible();

  const send = popup.getByRole('button', { name: 'Send 30 tabs' });
  const list = popup.getByRole('list', { name: 'Tabs to send' });
  const fits = async () => {
    await expect(send).toBeInViewport({ ratio: 1 });
    expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await popup.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(600);
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  };
  await fits();
  await popup.keyboard.press('/');
  await expect(popup.getByRole('searchbox', { name: 'Find a group' })).toBeFocused();
  await popup.getByText('Filters', { exact: true }).click();
  await fits();
});

test('the toolbar icon opens the send popup only with the popup toolbar action', async ({ worker, extensionId }) => {
  const popup = () => worker.evaluate(() => chrome.action.getPopup({}));
  await expect.poll(popup).toBe('');
  await worker.evaluate(() => chrome.storage.local.set({ deviceSettings: { toolbarAction: 'popup' } }));
  await expect.poll(popup).toBe(`chrome-extension://${extensionId}/send.html`);
  await worker.evaluate(() => chrome.storage.local.set({ deviceSettings: { toolbarAction: 'sendWindow' } }));
  await expect.poll(popup).toBe('');
});
