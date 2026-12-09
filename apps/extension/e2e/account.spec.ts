import type { Page } from '@playwright/test';
import { openPages, sendWindow } from './fixtures';
import {
  ARGON2,
  createAccount,
  enterNewPassphrase,
  expect,
  expectTabs,
  joinAccount,
  PASSPHRASE,
  RECOVERY_KEY,
  signIn,
  test,
} from './sync-fixtures';

const NEW_PASSPHRASE = 'a passphrase set after recovery';
const RESET_PASSPHRASE = 'the passphrase of the reset key';

const alert = (page: Page) => page.getByRole('alert');

test('the first device makes the key, shows its recovery key once, and a second device joins by passphrase', async ({
  first,
  second,
  server,
}) => {
  const { page, recoveryKey } = await createAccount(first, server);
  await page.getByRole('button', { name: 'I saved it' }).click();
  await expect(page.getByText(recoveryKey)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Devices' })).toBeVisible();
  await expect(page.getByText(recoveryKey)).toHaveCount(0);

  const other = await joinAccount(second, server, 'second');
  await expect(other.locator('.device')).toHaveText([/^first/, /^second.*This device$/]);

  await openPages(first.context, ['shared']);
  await sendWindow(first.worker);
  await expectTabs(second, ['Page shared']);
});

test('a passphrase typed differently twice, or too short, makes no key', async ({ first, server }) => {
  const page = await signIn(first, server, 'first');
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByLabel('Confirm passphrase').fill(`${PASSPHRASE}!`);
  await page.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(alert(page)).toHaveText('The two passphrases differ.');

  await enterNewPassphrase(page, 'short', 'Turn on sync');
  await expect(alert(page)).toHaveText('A passphrase takes 12 to 1024 characters.');
  await expect(page.locator('.recovery-key')).toHaveCount(0);
});

test('a wrong passphrase, a short one, and a wrong recovery key do not join, each in its own words', async ({
  first,
  second,
  server,
}) => {
  const { recoveryKey } = await createAccount(first, server);
  const other = await signIn(second, server, 'second');

  await other.getByLabel('Passphrase').fill(`not ${PASSPHRASE}`);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(alert(other)).toHaveText('That passphrase does not open this account.', ARGON2);

  await other.getByLabel('Passphrase').fill('short');
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(alert(other)).toHaveText('A passphrase takes 12 to 1024 characters.');

  const wrong = Array(13).fill('0000').join('-');
  expect(wrong).not.toBe(recoveryKey);
  await other.getByRole('button', { name: 'Use recovery key' }).click();
  await other.getByLabel('Recovery key').fill(wrong);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(alert(other)).toHaveText('That recovery key does not open this account.');
  await expect(other.getByLabel('Recovery key')).toBeVisible();
});

test('a device joins by the recovery key and sets a new passphrase, which the next join takes', async ({
  first,
  second,
  server,
}) => {
  const { page, recoveryKey } = await createAccount(first, server);
  const other = await signIn(second, server, 'second');
  await other.getByRole('button', { name: 'Use recovery key' }).click();
  await other.getByLabel('Recovery key').fill(recoveryKey.toLowerCase().replaceAll('-', ' '));
  await other.getByRole('button', { name: 'Join' }).click();
  await other.getByRole('button', { name: 'Set a new passphrase' }).click();
  await enterNewPassphrase(other, NEW_PASSPHRASE, 'Save passphrase');
  await expect(other.getByRole('status')).toHaveText('The new passphrase is set. Other devices keep syncing.', ARGON2);

  await page.getByRole('button', { name: 'Sign out' }).click();
  const again = await signIn(first, server, 'first again');
  await again.getByLabel('Passphrase').fill(PASSPHRASE);
  await again.getByRole('button', { name: 'Join' }).click();
  await expect(alert(again)).toHaveText('That passphrase does not open this account.', ARGON2);
  await again.getByLabel('Passphrase').fill(NEW_PASSPHRASE);
  await again.getByRole('button', { name: 'Join' }).click();
  await expect(again.locator('.device')).toHaveText([/^second/, /^first again.*This device$/], ARGON2);
});

test('a new recovery key opens the account, and the one it replaces does not', async ({ first, second, server }) => {
  const { page, recoveryKey } = await createAccount(first, server);
  await page.getByRole('button', { name: 'I saved it' }).click();
  await page.getByRole('button', { name: 'Make a new recovery key' }).click();
  const shown = page.locator('.recovery-key');
  await expect(shown).toHaveText(RECOVERY_KEY);
  const made = await shown.innerText();
  expect(made).not.toBe(recoveryKey);

  const other = await signIn(second, server, 'second');
  await other.getByRole('button', { name: 'Use recovery key' }).click();
  await other.getByLabel('Recovery key').fill(recoveryKey);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(alert(other)).toHaveText('That recovery key does not open this account.');
  await other.getByLabel('Recovery key').fill(made);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(other.locator('.device')).toHaveText([/^first/, /^second.*This device$/]);
});

test('a reset sends the other device to rejoin, and the new passphrase brings it back with its list', async ({
  first,
  second,
  server,
}) => {
  const { page, recoveryKey } = await createAccount(first, server);
  await page.getByRole('button', { name: 'I saved it' }).click();
  const other = await joinAccount(second, server, 'second');
  await openPages(first.context, ['before']);
  await sendWindow(first.worker);
  await expectTabs(second, ['Page before']);

  await page.getByRole('button', { name: 'Reset encryption' }).click();
  await expect(page.getByText(/Every other device stops syncing until you enter the new passphrase on it/)).toBeVisible();
  await enterNewPassphrase(page, RESET_PASSPHRASE, 'Reset encryption');
  const shown = page.locator('.recovery-key');
  await expect(shown).toHaveText(RECOVERY_KEY, ARGON2);
  expect(await shown.innerText()).not.toBe(recoveryKey);

  await openPages(second.context, ['offline']);
  await sendWindow(second.worker);
  await expect(async () => {
    await second.worker.evaluate(() => (globalThis as any).savetabTest.sync());
    await expect(other.getByRole('status')).toHaveText(/reset on another device/, { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await other.getByLabel('Passphrase').fill(PASSPHRASE);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(alert(other)).toHaveText('That passphrase does not open this account.', ARGON2);
  await other.getByLabel('Passphrase').fill(RESET_PASSPHRASE);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(other.getByRole('heading', { name: 'Encryption' })).toBeVisible(ARGON2);

  await expectTabs(second, ['Page offline', 'Page before']);
  await expectTabs(first, ['Page offline', 'Page before']);
});

test('removing a device signs it out, and signing out leaves the account', async ({ first, second, server }) => {
  const { page } = await createAccount(first, server);
  const other = await joinAccount(second, server, 'second');
  await expect(other.locator('.device')).toHaveCount(2);

  await page.locator('.device', { hasText: 'second' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.device')).toHaveText([/^first.*This device$/]);
  await expect(async () => {
    await second.worker.evaluate(() => (globalThis as any).savetabTest.sync());
    await expect(other.getByRole('status')).toHaveText(/The server signed this device out/, { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});
