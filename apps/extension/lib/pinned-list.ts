import { browser, type Browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { onetabUrl } from './onetab-page';

type PinnedList = Pick<Browser.tabs.Tab, 'windowId' | 'index'> & { url: string };

/** The pinned tabs that show a page of the list, as they were before an update closed them. */
const pinnedListsItem = storage.defineItem<PinnedList[]>('local:pinnedLists', { fallback: [] });

/** Longer than an update takes to stop the background once it has closed the extension's tabs. */
const SAVE_DELAY_MS = 1000;

async function pinnedLists(): Promise<PinnedList[]> {
  const tabs = await browser.tabs.query({ pinned: true });
  return tabs.flatMap(({ url, windowId, index }) => (url?.startsWith(onetabUrl()) ? [{ url, windowId, index }] : []));
}

let saving: ReturnType<typeof setTimeout> | undefined;

/**
 * Remember the pinned lists once the tabs have settled. An update closes them and stops the background
 * before the delay ends, so the record still holds them. A tab the user closes leaves it.
 */
export function savePinnedLists(): void {
  clearTimeout(saving);
  saving = setTimeout(async () => pinnedListsItem.setValue(await pinnedLists()), SAVE_DELAY_MS);
}

/** Open the pinned lists an update closed. One applied at browser startup finds them restored with the session. */
export async function reopenPinnedLists(): Promise<void> {
  const [saved, open] = await Promise.all([pinnedListsItem.getValue(), pinnedLists()]);
  const windows = new Set((await browser.windows.getAll()).map((w) => w.id));
  for (const { url, windowId, index } of saved.slice(open.length)) {
    const place = windows.has(windowId) ? { windowId, index } : {};
    await browser.tabs.create({ url, pinned: true, active: false, ...place });
  }
}
