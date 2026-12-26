import { By, until, type WebDriver } from 'selenium-webdriver';
import type { Driver } from 'selenium-webdriver/firefox.js';
import { startSyncServer } from '../e2e/sync-server';
import { evaluate, EXT, expect, find, test as base, texts, withDriver, withExtension, type Firefox } from './fixtures';

/** Two Firefox profiles and a sync server that takes a login from either. */
export const test = base.extend<{ second: Firefox; server: string }, { secondDriver: Driver }>({
  secondDriver: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await withDriver(use);
    },
    { scope: 'worker' },
  ],
  second: async ({ secondDriver }, use) => {
    await withExtension(secondDriver, use);
  },
  // The redirect URI comes from the add-on id, so both profiles share it.
  server: async ({ ff }, use) => {
    const server = await startSyncServer([await evaluate(ff, async () => browser.identity.getRedirectURL())]);
    await use(server.url);
    await server.stop();
  },
});

/** Wait until the profile's list, the page its driver is on, shows exactly `titles`. Each try runs a cycle, since the alarm that pulls fires once a minute. */
export async function expectTabs(ff: Firefox, titles: string[]): Promise<void> {
  await expect
    .poll(
      async () => {
        await evaluate(ff, async () => {
          const bg = (await browser.runtime.getBackgroundPage()) as any;
          await bg.savetabTest.sync();
        });
        return texts(ff.driver, '.tab-link');
      },
      { timeout: 15_000 },
    )
    .toEqual(titles);
}

/** The passphrase the fixtures' accounts are made with. */
export const PASSPHRASE = 'e2e passphrase of the account';
/** Crockford base32 in 13 groups of 4. */
export const RECOVERY_KEY = /^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/;
/** Argon2id at 64 MiB runs before the page answers a passphrase step. */
export const ARGON2 = { timeout: 15_000 };

/** A labelled input, by the start of its label. */
export const field = (label: string) => By.xpath(`//label[starts-with(normalize-space(.), '${label}')]/input`);
export const button = (name: string) => By.xpath(`//main//button[normalize-space()='${name}']`);

export async function fill(driver: WebDriver, label: string, text: string): Promise<void> {
  const input = await find(driver, field(label));
  await input.clear();
  await input.sendKeys(text);
}

export async function click(driver: WebDriver, name: string): Promise<void> {
  await (await find(driver, button(name))).click();
}

/** Open the rows of the devices, the passphrase, and the recovery key. */
export async function openDevices(driver: WebDriver): Promise<void> {
  await (await find(driver, By.xpath(`//summary[normalize-space()='Devices and encryption']`))).click();
}

/** The words of the first card of the settings: the sync state, or the sign-in step under way. */
export const cardText = async (driver: WebDriver) => (await texts(driver, '.sync-card')).join();

/** Open the profile's settings in the window its driver is on, and sign in. The e2e server's issuer logs every visitor in as one user. */
export async function signIn(ff: Firefox, server: string, deviceName: string): Promise<void> {
  await evaluate(ff, (url: string) => browser.storage.local.set({ e2eSyncServer: url }), server);
  // It forwards to the settings. A list page that is open already would only change its hash and keep its state.
  await ff.driver.get(`${EXT}/options.html`);
  await (await find(ff.driver, By.xpath(`//button[starts-with(normalize-space(), 'Device name')]`))).click();
  await fill(ff.driver, 'Device name', deviceName);
  await click(ff.driver, 'Sign in');
  // Firefox takes from 0.3 s to over 6 s to open its login window and land on the redirect.
  await ff.driver.wait(until.elementLocated(field('Passphrase')), 30_000);
}

/** Type a new passphrase twice and submit it with the button `submit`. */
export async function enterNewPassphrase(driver: WebDriver, passphrase: string, submit: string): Promise<void> {
  await fill(driver, 'Passphrase', passphrase);
  await fill(driver, 'Confirm passphrase', passphrase);
  await click(driver, submit);
}

/** Sign in as the account's first device with `passphrase`, save the recovery key it shows, and return it. The driver stays on the settings. */
export async function createAccount(ff: Firefox, server: string, passphrase = PASSPHRASE): Promise<string> {
  await signIn(ff, server, 'first');
  await enterNewPassphrase(ff.driver, passphrase, 'Turn on sync');
  await expect.poll(() => texts(ff.driver, 'code.recovery-key'), ARGON2).toEqual([expect.stringMatching(RECOVERY_KEY)]);
  const [recoveryKey] = await texts(ff.driver, 'code.recovery-key');
  await click(ff.driver, 'I saved it');
  return recoveryKey!;
}

/** Sign in to an account another device made, and join by its passphrase. The driver stays on the settings. */
export async function joinAccount(ff: Firefox, server: string, deviceName: string, passphrase = PASSPHRASE): Promise<void> {
  await signIn(ff, server, deviceName);
  await fill(ff.driver, 'Passphrase', passphrase);
  await click(ff.driver, 'Turn on sync');
  await expect.poll(() => texts(ff.driver, 'summary'), ARGON2).toContain('Devices and encryption');
}
