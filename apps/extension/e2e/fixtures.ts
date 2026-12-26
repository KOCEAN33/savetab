import { test as base, chromium, type BrowserContext, type CDPSession, type Locator, type Page, type Worker } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const EXTENSION = path.resolve(import.meta.dirname, '../.output/chrome-mv3-e2e');

// A real server, not context.route: tabs the extension opens in the background start
// loading before Playwright can attach request interception to them.
/** A 1x1 PNG, served as every page's `/favicon.ico`. */
const ICON = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const server = createServer((req, res) => {
  if (req.url === '/favicon.ico') {
    res.writeHead(200, { 'content-type': 'image/png' });
    return res.end(ICON);
  }
  const n = (req.url ?? '/').slice(1);
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<title>Page ${n}</title><h1>Page ${n}</h1>`);
}).listen(0, '127.0.0.1');
server.unref();
await new Promise((r) => server.once('listening', r));
export const SITE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

/** A running browser with no extension in it. */
export interface Browser {
  context: BrowserContext;
  cdp: CDPSession;
}

/** Start a browser and hand it to `use`. The tests of a worker share it, since a start costs more than most of them. */
export async function withBrowser(use: (browser: Browser) => Promise<void>): Promise<void> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    // Without both, the browser refuses the `Extensions` commands.
    args: ['--enable-unsafe-extension-debugging'],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  await use({ context, cdp: await context.browser()!.newBrowserCDPSession() });
  await context.close();
}

/** Install the extension, in English, hand the browser to `use`, and leave it as it was. Removing the extension deletes all it stored. */
export async function withExtension({ context, cdp }: Browser, use: (context: BrowserContext) => Promise<void>): Promise<void> {
  const started = context.waitForEvent('serviceworker');
  const { id } = (await cdp.send('Extensions.loadUnpacked', { path: EXTENSION })) as { id: string };
  // Playwright's locale reaches a tab the extension opens only after it starts loading, so under
  // "Automatic" that tab can show in the language of the machine.
  await (await started).evaluate(() => chrome.storage.local.set({ deviceSettings: { language: 'en' } }));
  await use(context);
  // The browser ends with its last page.
  const blank = await context.newPage();
  const { targetInfo } = await (await context.newCDPSession(blank)).send('Target.getTargetInfo');
  await cdp.send('Extensions.uninstall', { id });
  // `context.pages()` learns of a tab the extension just opened only later, when the next test runs.
  const { targetInfos } = await cdp.send('Target.getTargets');
  for (const { type, targetId } of targetInfos)
    if (type === 'page' && targetId !== targetInfo.targetId) await cdp.send('Target.closeTarget', { targetId });
  await expect.poll(() => context.pages()).toEqual([blank]);
}

export async function workerOf(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
}

export const test = base.extend<{ context: BrowserContext; worker: Worker; extensionId: string }, { firstBrowser: Browser }>({
  firstBrowser: [
    // Playwright requires an object pattern for the fixtures argument, even an empty one.
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await withBrowser(use);
    },
    { scope: 'worker' },
  ],
  context: async ({ firstBrowser }, use) => {
    await withExtension(firstBrowser, use);
  },
  worker: async ({ context }, use) => {
    await use(await workerOf(context));
  },
  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },
});

export const expect = test.expect;

/** Open `names` as tabs in the first window and return the page for the last one, which is active. */
export async function openPages(context: BrowserContext, names: string[]): Promise<Page> {
  let last: Page | undefined;
  for (const n of names) {
    last = await context.newPage();
    await last.goto(`${SITE}/${n}`);
  }
  for (const p of context.pages()) if (p.url() === 'about:blank') await p.close();
  await last!.bringToFront();
  return last!;
}

/** Same code path as the toolbar icon, through the e2e-only hook. */
export async function sendWindow(worker: Worker, action = 'sendWindow'): Promise<void> {
  await worker.evaluate(async (a) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await (globalThis as any).savetabTest.sendTabs(a, tab);
  }, action);
}

export async function onetabPage(context: BrowserContext, extensionId: string): Promise<Page> {
  const url = `chrome-extension://${extensionId}/onetab.html`;
  const found = context.pages().find((p) => p.url().startsWith(url));
  if (found) return found;
  return context.waitForEvent('page', { predicate: (p) => p.url().startsWith(url) });
}

export function openUrls(context: BrowserContext): string[] {
  return context
    .pages()
    .map((p) => p.url())
    .filter((u) => u.startsWith(SITE));
}

/**
 * An open list page holding `groups` in order, each a list of link titles, put there as links
 * dropped from another page. "A" links to https://a.example/.
 */
export async function listWith(context: BrowserContext, extensionId: string, groups: string[][]): Promise<Page> {
  const list = await context.newPage();
  await list.goto(`chrome-extension://${extensionId}/onetab.html`);
  for (const [i, titles] of [...groups].reverse().entries()) {
    await list.locator('.list-page').evaluate((el, titles) => {
      const data = new DataTransfer();
      data.setData('text/html', titles.map((t) => `<a href="https://${t.toLowerCase()}.example/">${t}</a>`).join(' '));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, titles);
    await expect(list.locator('.group')).toHaveCount(i + 1);
  }
  return list;
}

/** The link titles of each group on screen, such as ['A B', 'C']. */
export function shownGroups(list: Page): Promise<string[]> {
  return list
    .locator('main .group')
    .evaluateAll((all) => all.map((g) => [...g.querySelectorAll('.tab-link')].map((a) => a.textContent).join(' ')));
}

export const treeRow = (list: Page, name: string) =>
  list.locator('.tree-row').filter({ has: list.locator('.tree-name', { hasText: name }) }).first();

export const linkRow = (list: Page, title: string) => list.locator('main .tab').filter({ has: list.locator('.tab-link', { hasText: title.length === 1 ? new RegExp(`^${title}$`) : title }) });

export async function newFolder(list: Page, name: string): Promise<void> {
  await list.getByRole('button', { name: 'New folder' }).click();
  await list.getByRole('textbox', { name: 'Folder name' }).fill(name);
  await list.keyboard.press('Enter');
  await expect(treeRow(list, name)).toBeVisible();
}

/** Press on the left part of `from` and move to a point of `to`, `y` of its height down, keeping the button down. */
export async function dragOver(page: Page, from: Locator, to: Locator, y = 0.5): Promise<void> {
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + Math.min(60, a.width / 2), a.y + a.height / 2);
  await page.mouse.down();
  await moveTo(page, to, y);
}

export async function moveTo(page: Page, to: Locator, y = 0.5): Promise<void> {
  const b = (await to.boundingBox())!;
  await page.mouse.move(b.x + Math.min(60, b.width / 2), b.y + b.height * y, { steps: 3 });
}

export async function drop(page: Page): Promise<void> {
  await page.mouse.up();
}

/** Drag `from` to a point of `to` and drop it there. */
export async function drag(page: Page, from: Locator, to: Locator, y = 0.5): Promise<void> {
  await dragOver(page, from, to, y);
  await drop(page);
}

/** Read or write a record of the list's table past the extension. An open page shows a write after a reload. */
export function storedItem(page: Page, action: 'get' | 'put', value: unknown): Promise<any> {
  return page.evaluate(
    ([action, value]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('savetab');
        open.addEventListener('success', () => {
          const store = open.result.transaction('items', 'readwrite').objectStore('items');
          const request = action === 'get' ? store.get(value as string) : store.put(value);
          request.addEventListener('success', () => (open.result.close(), resolve(request.result)));
          request.addEventListener('error', () => reject(request.error));
        });
      }),
    [action, value] as const,
  );
}
