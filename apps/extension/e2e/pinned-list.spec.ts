import { expect, listWith, test } from './fixtures';

test('a pinned list stays pinned in its window when another window asks to move it there', async ({ context, worker, extensionId }) => {
  const list = await listWith(context, extensionId, [['A']]);
  const currentTab = () => list.evaluate(() => chrome.tabs.getCurrent());
  const { windowId } = (await list.evaluate(async () => {
    const tab = await chrome.tabs.getCurrent();
    return chrome.tabs.update(tab!.id!, { pinned: true });
  }))!;

  await worker.evaluate(async () => {
    await chrome.storage.local.set({ deviceSettings: { language: 'en', openOneTabMode: 'move' } });
    const other = await chrome.windows.create({ url: 'about:blank' });
    await (globalThis as any).savetabTest.onMenuClick({ menuItemId: 'display' }, other!.tabs![0]);
  });

  expect(await currentTab()).toMatchObject({ pinned: true, windowId, active: true });
});
