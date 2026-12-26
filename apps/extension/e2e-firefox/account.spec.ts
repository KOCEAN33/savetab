import type { WebDriver } from 'selenium-webdriver';
import { evaluate, EXT, expect, onetabPage, openPages, sendWindow, texts, type Firefox } from './fixtures';
import {
  ARGON2,
  cardText,
  click,
  createAccount,
  enterNewPassphrase,
  expectTabs,
  fill,
  joinAccount,
  openDevices,
  PASSPHRASE,
  RECOVERY_KEY,
  signIn,
  test,
} from './sync-fixtures';

const NEW_PASSPHRASE = 'a passphrase set after recovery';
const RESET_PASSPHRASE = 'the passphrase of the reset key';

const alert = (driver: WebDriver) => texts(driver, '[role=alert]');
const devices = (driver: WebDriver) => texts(driver, '.device > span > span:first-child');

/** Run a sync cycle in the profile's background now. */
const syncNow = (ff: Firefox) =>
  evaluate(ff, async () => {
    const bg = (await browser.runtime.getBackgroundPage()) as any;
    await bg.savetabTest.sync();
  });

test('the first device makes the key, shows its recovery key once, and a second device joins by passphrase', async ({
  ff: first,
  second,
  server,
}) => {
  const recoveryKey = await createAccount(first, server);
  await expect.poll(() => texts(first.driver, 'code.recovery-key')).toEqual([]);
  await first.driver.navigate().refresh();
  await expect.poll(() => texts(first.driver, 'summary')).toContain('Devices and encryption');
  expect(await texts(first.driver, 'code.recovery-key')).toEqual([]);
  expect(recoveryKey).toMatch(RECOVERY_KEY);

  await joinAccount(second, server, 'second');
  await openDevices(second.driver);
  await expect.poll(() => devices(second.driver)).toEqual(['first', 'second']);

  await second.driver.get(`${EXT}/onetab.html`);
  await openPages(first, ['shared']);
  await sendWindow(first);
  await expectTabs(second, ['Page shared']);
});

test('a passphrase typed differently twice, or too short, makes no key', async ({ ff, server }) => {
  const { driver } = ff;
  await signIn(ff, server, 'first');
  await fill(driver, 'Passphrase', PASSPHRASE);
  await fill(driver, 'Confirm passphrase', `${PASSPHRASE}!`);
  await click(driver, 'Turn on sync');
  await expect.poll(() => alert(driver)).toEqual(['The two passphrases differ.']);

  await enterNewPassphrase(driver, 'short', 'Turn on sync');
  await expect.poll(() => alert(driver)).toEqual(['A passphrase takes 12 to 1024 characters.']);
  expect(await texts(driver, 'code.recovery-key')).toEqual([]);
});

test('a wrong passphrase, a short one, and a wrong recovery key do not join, each in its own words', async ({
  ff: first,
  second,
  server,
}) => {
  const recoveryKey = await createAccount(first, server);
  const { driver } = second;
  await signIn(second, server, 'second');

  await fill(driver, 'Passphrase', `not ${PASSPHRASE}`);
  await click(driver, 'Turn on sync');
  await expect.poll(() => alert(driver), ARGON2).toEqual(['That passphrase does not open this account.']);

  await fill(driver, 'Passphrase', 'short');
  await click(driver, 'Turn on sync');
  await expect.poll(() => alert(driver)).toEqual(['A passphrase takes 12 to 1024 characters.']);

  const wrong = Array(13).fill('0000').join('-');
  expect(wrong).not.toBe(recoveryKey);
  await click(driver, 'Use recovery key');
  await fill(driver, 'Recovery key', wrong);
  await click(driver, 'Turn on sync');
  await expect.poll(() => alert(driver)).toEqual(['That recovery key does not open this account.']);
});

test('a device joins by the recovery key and sets a new passphrase, which the next join takes', async ({
  ff: first,
  second,
  server,
}) => {
  const recoveryKey = await createAccount(first, server);
  await signIn(second, server, 'second');
  await click(second.driver, 'Use recovery key');
  await fill(second.driver, 'Recovery key', recoveryKey.toLowerCase().replaceAll('-', ' '));
  await click(second.driver, 'Turn on sync');
  await expect.poll(() => cardText(second.driver), ARGON2).toContain('Set a new passphrase');
  await enterNewPassphrase(second.driver, NEW_PASSPHRASE, 'Save passphrase');
  await expect
    .poll(() => cardText(second.driver), ARGON2)
    .toContain('The new passphrase is set. Other devices keep syncing.');

  await openDevices(first.driver);
  await click(first.driver, 'Sign out');
  // Signing in loads another page, which would cut off the request that removes the device.
  await expect.poll(() => cardText(first.driver)).toContain('Use on several devices');
  await signIn(first, server, 'first again');
  await fill(first.driver, 'Passphrase', PASSPHRASE);
  await click(first.driver, 'Turn on sync');
  await expect.poll(() => alert(first.driver), ARGON2).toEqual(['That passphrase does not open this account.']);
  await fill(first.driver, 'Passphrase', NEW_PASSPHRASE);
  await click(first.driver, 'Turn on sync');
  await expect.poll(() => texts(first.driver, 'summary'), ARGON2).toContain('Devices and encryption');
  await openDevices(first.driver);
  await expect.poll(() => devices(first.driver)).toEqual(['second', 'first again']);
});

test('a new recovery key opens the account, and the one it replaces does not', async ({ ff: first, second, server }) => {
  const recoveryKey = await createAccount(first, server);
  await openDevices(first.driver);
  await click(first.driver, 'Make a new one');
  await expect
    .poll(() => texts(first.driver, 'code.recovery-key'), { timeout: 5000 })
    .toEqual([expect.stringMatching(RECOVERY_KEY)]);
  const [made] = await texts(first.driver, 'code.recovery-key');
  expect(made).not.toBe(recoveryKey);

  const { driver } = second;
  await signIn(second, server, 'second');
  await click(driver, 'Use recovery key');
  await fill(driver, 'Recovery key', recoveryKey);
  await click(driver, 'Turn on sync');
  await expect.poll(() => alert(driver)).toEqual(['That recovery key does not open this account.']);
  await fill(driver, 'Recovery key', made!);
  await click(driver, 'Turn on sync');
  await openDevices(driver);
  await expect.poll(() => devices(driver), { timeout: 5000 }).toEqual(['first', 'second']);
});

test('a reset sends the other device to rejoin, and the new passphrase brings it back with its list', async ({
  ff: first,
  second,
  server,
}) => {
  const recoveryKey = await createAccount(first, server);
  await joinAccount(second, server, 'second');
  await openPages(first, ['before']);
  await sendWindow(first);
  await second.driver.get(`${EXT}/onetab.html`);
  await expectTabs(second, ['Page before']);

  await onetabPage(first);
  await first.driver.get(`${EXT}/onetab.html#settings`);
  await openDevices(first.driver);
  await click(first.driver, 'Reset');
  await expect
    .poll(async () => (await texts(first.driver, 'p')).join())
    .toContain('Every other device stops syncing until you enter the new passphrase on it');
  await enterNewPassphrase(first.driver, RESET_PASSPHRASE, 'Reset encryption');
  await expect.poll(() => texts(first.driver, 'code.recovery-key'), ARGON2).toEqual([expect.stringMatching(RECOVERY_KEY)]);
  expect((await texts(first.driver, 'code.recovery-key'))[0]).not.toBe(recoveryKey);

  await openPages(second, ['offline']);
  await sendWindow(second);
  await onetabPage(second);
  await second.driver.get(`${EXT}/onetab.html#settings`);
  await expect
    .poll(
      async () => {
        await syncNow(second);
        return cardText(second.driver);
      },
      { timeout: 15_000 },
    )
    .toMatch(/reset on another device/);

  await fill(second.driver, 'Passphrase', PASSPHRASE);
  await click(second.driver, 'Turn sync back on');
  await expect.poll(() => alert(second.driver), ARGON2).toEqual(['That passphrase does not open this account.']);
  await fill(second.driver, 'Passphrase', RESET_PASSPHRASE);
  await click(second.driver, 'Turn sync back on');
  await expect.poll(() => cardText(second.driver), ARGON2).not.toContain('Enter the new passphrase');

  await second.driver.get(`${EXT}/onetab.html`);
  await expectTabs(second, ['Page offline', 'Page before']);
  await first.driver.get(`${EXT}/onetab.html`);
  await expectTabs(first, ['Page offline', 'Page before']);
});

test('a removed device signs in again from its card, and signing out leaves the account', async ({ ff: first, second, server }) => {
  await createAccount(first, server);
  await joinAccount(second, server, 'second');
  await openDevices(first.driver);
  // The page asks the server for its device list every few seconds.
  await expect.poll(() => devices(first.driver), { timeout: 10_000 }).toEqual(['first', 'second']);

  await click(first.driver, 'Remove');
  await expect.poll(() => devices(first.driver)).toEqual(['first']);
  await expect
    .poll(
      async () => {
        await syncNow(second);
        return cardText(second.driver);
      },
      { timeout: 15_000 },
    )
    .toMatch(/The server signed this device out/);

  await click(second.driver, 'Sign in again');
  await fill(second.driver, 'Passphrase', PASSPHRASE);
  await click(second.driver, 'Turn on sync');
  await expect.poll(() => cardText(second.driver), ARGON2).toContain('Synced');

  await click(first.driver, 'Sign out');
  await expect.poll(() => cardText(first.driver)).toContain('Use on several devices');
});
