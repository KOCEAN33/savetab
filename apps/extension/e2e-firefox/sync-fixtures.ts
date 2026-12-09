import { By, type WebDriver } from 'selenium-webdriver';
import { startSyncServer } from '../e2e/sync-server';
import { evaluate, EXT, expect, find, test as base, texts, withFirefox, type Firefox } from './fixtures';

/** Two Firefox profiles and a sync server that takes a login from either. */
export const test = base.extend<{ second: Firefox; server: string }>({
  // oxlint-disable-next-line no-empty-pattern
  second: async ({}, use) => {
    await withFirefox(use);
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
export const button = (name: string) => By.xpath(`//button[normalize-space()='${name}']`);

export async function fill(driver: WebDriver, label: string, text: string): Promise<void> {
  const input = await find(driver, field(label));
  await input.clear();
  await input.sendKeys(text);
}

export async function click(driver: WebDriver, name: string): Promise<void> {
  await (await find(driver, button(name))).click();
}

/** Open the profile's sync page in the window its driver is on, and sign in. The e2e server's issuer logs every visitor in as one user. */
export async function signIn(ff: Firefox, server: string, deviceName: string): Promise<void> {
  await evaluate(ff, (url: string) => browser.storage.local.set({ e2eSyncServer: url }), server);
  await ff.driver.get(`${EXT}/account.html`);
  await fill(ff.driver, 'Device name', deviceName);
  await click(ff.driver, 'Sign in');
}

/** Type a new passphrase twice and submit it with the button `submit`. */
export async function enterNewPassphrase(driver: WebDriver, passphrase: string, submit: string): Promise<void> {
  await fill(driver, 'Passphrase', passphrase);
  await fill(driver, 'Confirm passphrase', passphrase);
  await click(driver, submit);
}

/** Sign in as the account's first device with `passphrase`, and return the recovery key it shows. The driver stays on the sync page. */
export async function createAccount(ff: Firefox, server: string, passphrase = PASSPHRASE): Promise<string> {
  await signIn(ff, server, 'first');
  await enterNewPassphrase(ff.driver, passphrase, 'Turn on sync');
  await expect.poll(() => texts(ff.driver, 'code.recovery-key'), ARGON2).toEqual([expect.stringMatching(RECOVERY_KEY)]);
  return (await texts(ff.driver, 'code.recovery-key'))[0]!;
}

/** Sign in to an account another device made, and join by its passphrase. The driver stays on the sync page. */
export async function joinAccount(ff: Firefox, server: string, deviceName: string, passphrase = PASSPHRASE): Promise<void> {
  await signIn(ff, server, deviceName);
  await fill(ff.driver, 'Passphrase', passphrase);
  await click(ff.driver, 'Join');
  await expect.poll(() => texts(ff.driver, 'h2'), ARGON2).toContain('Encryption');
}
