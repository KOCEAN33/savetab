import type { WebDriver } from 'selenium-webdriver';
import { evaluate, EXT, expect, openPages, sendWindow, texts, type Firefox } from './fixtures';
import {
  ARGON2,
  click,
  createAccount,
  enterNewPassphrase,
  expectTabs,
  fill,
  joinAccount,
  PASSPHRASE,
  RECOVERY_KEY,
  signIn,
  test,
} from './sync-fixtures';

const NEW_PASSPHRASE = 'a passphrase set after recovery';

const alert = (driver: WebDriver) => texts(driver, '[role=alert]');
const devices = (driver: WebDriver) => texts(driver, '.device span:first-child');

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
  await click(first.driver, 'I saved it');
  await expect.poll(() => texts(first.driver, 'code.recovery-key')).toEqual([]);
  await first.driver.navigate().refresh();
  await expect.poll(() => texts(first.driver, 'h2')).toContain('Devices');
  expect(await texts(first.driver, 'code.recovery-key')).toEqual([]);
  expect(recoveryKey).toMatch(RECOVERY_KEY);

  await joinAccount(second, server, 'second');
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
  await click(driver, 'Join');
  await expect.poll(() => alert(driver), ARGON2).toEqual(['That passphrase does not open this account.']);

  await fill(driver, 'Passphrase', 'short');
  await click(driver, 'Join');
  await expect.poll(() => alert(driver)).toEqual(['A passphrase takes 12 to 1024 characters.']);

  const wrong = Array(13).fill('0000').join('-');
  expect(wrong).not.toBe(recoveryKey);
  await click(driver, 'Use recovery key');
  await fill(driver, 'Recovery key', wrong);
  await click(driver, 'Join');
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
  await click(second.driver, 'Join');
  await click(second.driver, 'Set a new passphrase');
  await enterNewPassphrase(second.driver, NEW_PASSPHRASE, 'Save passphrase');
  await expect
    .poll(() => texts(second.driver, '[role=status]'), ARGON2)
    .toEqual(['The new passphrase is set. Other devices keep syncing.']);

  await click(first.driver, 'Sign out');
  await signIn(first, server, 'first again');
  await fill(first.driver, 'Passphrase', PASSPHRASE);
  await click(first.driver, 'Join');
  await expect.poll(() => alert(first.driver), ARGON2).toEqual(['That passphrase does not open this account.']);
  await fill(first.driver, 'Passphrase', NEW_PASSPHRASE);
  await click(first.driver, 'Join');
  await expect.poll(() => devices(first.driver), ARGON2).toEqual(['second', 'first again']);
});

test('a new recovery key opens the account, and the one it replaces does not', async ({ ff: first, second, server }) => {
  const recoveryKey = await createAccount(first, server);
  await click(first.driver, 'I saved it');
  await click(first.driver, 'Make a new recovery key');
  await expect.poll(() => texts(first.driver, 'code.recovery-key')).toEqual([expect.stringMatching(RECOVERY_KEY)]);
  const [made] = await texts(first.driver, 'code.recovery-key');
  expect(made).not.toBe(recoveryKey);

  const { driver } = second;
  await signIn(second, server, 'second');
  await click(driver, 'Use recovery key');
  await fill(driver, 'Recovery key', recoveryKey);
  await click(driver, 'Join');
  await expect.poll(() => alert(driver)).toEqual(['That recovery key does not open this account.']);
  await fill(driver, 'Recovery key', made!);
  await click(driver, 'Join');
  await expect.poll(() => devices(driver)).toEqual(['first', 'second']);
});

test('removing a device signs it out, and signing out leaves the account', async ({ ff: first, second, server }) => {
  await createAccount(first, server);
  await joinAccount(second, server, 'second');
  // The page asks the server for its device list every few seconds.
  await expect.poll(() => devices(first.driver), { timeout: 10_000 }).toEqual(['first', 'second']);

  await click(first.driver, 'Remove');
  await expect.poll(() => devices(first.driver)).toEqual(['first']);
  await expect
    .poll(
      async () => {
        await syncNow(second);
        return (await texts(second.driver, '[role=status]')).join();
      },
      { timeout: 15_000 },
    )
    .toMatch(/The server signed this device out/);

  await click(first.driver, 'Sign out');
  await expect.poll(() => texts(first.driver, 'button')).toContain('Sign in');
});
