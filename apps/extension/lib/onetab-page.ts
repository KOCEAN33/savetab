import { browser, type Browser } from 'wxt/browser';
import { getDeviceSettings } from './settings';

export const ONETAB_PATH = '/onetab.html';

/** The screens beside the tree that are not a place in the list. The URL hash names the open one. */
export const VIEWS = ['settings', 'trash', 'io'] as const;
export type View = (typeof VIEWS)[number];

export function onetabUrl(): string {
  return browser.runtime.getURL(ONETAB_PATH);
}

/**
 * An open list. A page on settings, trash, or import does not count: the user has something open there,
 * such as a recovery key that shows once.
 */
async function findOneTab(): Promise<Browser.tabs.Tab | undefined> {
  const tabs = await browser.tabs.query({});
  return tabs.find((t) => t.url?.startsWith(onetabUrl()) && !VIEWS.some((v) => t.url!.endsWith(`#${v}`)));
}

/**
 * Show the OneTab page in `windowId`, reusing an open one per the "Open OneTab" option. A pinned one
 * stays in its window: Chrome unpins a tab it moves to another, and Firefox does not move it.
 */
export async function openOneTab(windowId?: number): Promise<void> {
  const existing = await findOneTab();
  if (!existing?.id) {
    await browser.tabs.create({ url: onetabUrl(), windowId, active: true });
    return;
  }
  const { openOneTabMode } = await getDeviceSettings();
  const target = openOneTabMode === 'move' && !existing.pinned && windowId !== undefined ? windowId : existing.windowId;
  if (existing.windowId !== target) await browser.tabs.move(existing.id, { windowId: target, index: -1 });
  await browser.tabs.update(existing.id, { active: true });
  await browser.windows.update(target, { focused: true });
}
