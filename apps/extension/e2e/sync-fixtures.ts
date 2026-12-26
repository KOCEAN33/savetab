import type { BrowserContext, Page, Worker } from '@playwright/test';
import { test as base, expect, withBrowser, withExtension, workerOf, type Browser } from './fixtures';
import { startSyncServer } from './sync-server';

export interface Profile {
  context: BrowserContext;
  worker: Worker;
  list: Page;
}

async function profile(context: BrowserContext): Promise<Profile> {
  const worker = await workerOf(context);
  const list = await context.newPage();
  await list.goto(`chrome-extension://${new URL(worker.url()).host}/onetab.html`);
  return { context, worker, list };
}

/** Two browser profiles and a sync server that takes a login from either. */
export const test = base.extend<{ first: Profile; second: Profile; server: string }, { secondBrowser: Browser }>({
  secondBrowser: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await withBrowser(use);
    },
    { scope: 'worker' },
  ],
  first: async ({ context }, use) => {
    await use(await profile(context));
  },
  second: async ({ secondBrowser }, use) => {
    await withExtension(secondBrowser, async (context) => use(await profile(context)));
  },
  server: [
    // Both profiles load the extension from one path, so they share its id and redirect URI.
    async ({ worker }, use) => {
      const server = await startSyncServer([await worker.evaluate(() => chrome.identity.getRedirectURL())]);
      await use(server.url);
      await server.stop();
    },
    { timeout: 120_000 },
  ],
});

export { expect };

/** The passphrase the fixtures' accounts are made with. */
export const PASSPHRASE = 'e2e passphrase of the account';
/** Crockford base32 in 13 groups of 4. */
export const RECOVERY_KEY = /^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/;
/** Argon2id at 64 MiB runs before the page answers a passphrase step. */
export const ARGON2 = { timeout: 15_000 };

/** The first card of the settings: the sync state, or the sign-in step under way. */
export const syncCard = (page: Page) => page.getByRole('region', { name: 'Sync' });

/** Open the rows of the devices, the passphrase, and the recovery key. */
export async function openDevices(page: Page): Promise<void> {
  await page.getByText('Devices and encryption').click();
}

/** Open the profile's settings and sign in. The e2e server's issuer logs every visitor in as one user. */
export async function signIn(p: Profile, server: string, deviceName: string): Promise<Page> {
  await p.worker.evaluate((url) => chrome.storage.local.set({ e2eSyncServer: url }), server);
  const page = await p.context.newPage();
  await page.goto(`chrome-extension://${new URL(p.worker.url()).host}/onetab.html#settings`);
  const card = syncCard(page);
  await card.getByRole('button', { name: 'Device name' }).click();
  await card.getByLabel('Device name').fill(deviceName);
  await card.getByRole('button', { name: 'Sign in' }).click();
  return page;
}

/** Type a new passphrase twice and submit it with the button `submit`. */
export async function enterNewPassphrase(page: Page, passphrase: string, submit: string): Promise<void> {
  await page.getByLabel('Passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm passphrase').fill(passphrase);
  await page.getByRole('button', { name: submit }).click();
}

/** Sign in as the account's first device with `passphrase`, save the recovery key it shows, and return its page and the key. */
export async function createAccount(p: Profile, server: string, passphrase = PASSPHRASE): Promise<{ page: Page; recoveryKey: string }> {
  const page = await signIn(p, server, 'first');
  await enterNewPassphrase(page, passphrase, 'Turn on sync');
  const shown = page.locator('.recovery-key');
  await expect(shown).toHaveText(RECOVERY_KEY, ARGON2);
  const recoveryKey = await shown.innerText();
  await page.getByRole('button', { name: 'I saved it' }).click();
  return { page, recoveryKey };
}

/** Sign in to an account another device made, and join by its passphrase. */
export async function joinAccount(p: Profile, server: string, deviceName: string, passphrase = PASSPHRASE): Promise<Page> {
  const page = await signIn(p, server, deviceName);
  await page.getByLabel('Passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(page.getByText('Devices and encryption')).toBeVisible(ARGON2);
  return page;
}

/** Wait until the profile's list shows exactly `titles`. Each try runs a cycle, since the alarm that pulls fires once a minute. */
export async function expectTabs(p: Profile, titles: string[]): Promise<void> {
  await expect(async () => {
    await p.worker.evaluate(() => (globalThis as any).savetabTest.sync());
    await expect(p.list.locator('.tab-link')).toHaveText(titles, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
}
