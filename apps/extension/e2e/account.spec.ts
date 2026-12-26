import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { openPages, sendWindow } from './fixtures';
import {
  ARGON2,
  createAccount,
  enterNewPassphrase,
  expect,
  expectTabs,
  joinAccount,
  openDevices,
  PASSPHRASE,
  RECOVERY_KEY,
  signIn,
  syncCard,
  test,
  type Profile,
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
  await expect(page.getByText(recoveryKey)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Devices and encryption')).toBeVisible();
  await expect(page.getByText(recoveryKey)).toHaveCount(0);

  const other = await joinAccount(second, server, 'second');
  await openDevices(other);
  await expect(other.locator('.device')).toHaveText([/^first/, /^second\s*This device/]);

  await openPages(first.context, ['shared']);
  await sendWindow(first.worker);
  await expectTabs(second, ['Page shared']);
});

test('a passphrase typed differently twice, or too short, makes no key', async ({ first, server }) => {
  const page = await signIn(first, server, 'first');
  await expect(page.getByRole('banner').getByRole('button', { name: 'Choose a passphrase' })).toBeVisible();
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
  await expect(other.getByRole('banner').getByRole('button', { name: 'Enter the passphrase' })).toBeVisible();

  await other.getByLabel('Passphrase').fill(`not ${PASSPHRASE}`);
  await other.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(alert(other)).toHaveText('That passphrase does not open this account.', ARGON2);

  await other.getByLabel('Passphrase').fill('short');
  await other.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(alert(other)).toHaveText('A passphrase takes 12 to 1024 characters.');

  const wrong = Array(13).fill('0000').join('-');
  expect(wrong).not.toBe(recoveryKey);
  await other.getByRole('button', { name: 'Use recovery key' }).click();
  await other.getByLabel('Recovery key').fill(wrong);
  await other.getByRole('button', { name: 'Turn on sync' }).click();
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
  await other.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(other.getByRole('heading', { name: 'Set a new passphrase' })).toBeVisible();
  await enterNewPassphrase(other, NEW_PASSPHRASE, 'Save passphrase');
  await expect(syncCard(other)).toContainText('The new passphrase is set. Other devices keep syncing.', ARGON2);

  await openDevices(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  const again = await signIn(first, server, 'first again');
  await again.getByLabel('Passphrase').fill(PASSPHRASE);
  await again.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(alert(again)).toHaveText('That passphrase does not open this account.', ARGON2);
  await again.getByLabel('Passphrase').fill(NEW_PASSPHRASE);
  await again.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(again.locator('.device')).toHaveText([/^second/, /^first again\s*This device/], ARGON2);
});

test('a new recovery key opens the account, and the one it replaces does not', async ({ first, second, server }) => {
  const { page, recoveryKey } = await createAccount(first, server);
  await openDevices(page);
  await page.getByRole('button', { name: 'Make a new one' }).click();
  const shown = page.locator('.recovery-key');
  await expect(shown).toHaveText(RECOVERY_KEY);
  const made = await shown.innerText();
  expect(made).not.toBe(recoveryKey);

  const other = await signIn(second, server, 'second');
  await other.getByRole('button', { name: 'Use recovery key' }).click();
  await other.getByLabel('Recovery key').fill(recoveryKey);
  await other.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(alert(other)).toHaveText('That recovery key does not open this account.');
  await other.getByLabel('Recovery key').fill(made);
  await other.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(other.locator('.device')).toHaveText([/^first/, /^second\s*This device/]);
});

test('a reset sends the other device to rejoin, and the new passphrase brings it back with its list', async ({
  first,
  second,
  server,
}) => {
  const { page, recoveryKey } = await createAccount(first, server);
  const other = await joinAccount(second, server, 'second');
  await openPages(first.context, ['before']);
  await sendWindow(first.worker);
  await expectTabs(second, ['Page before']);

  await openDevices(page);
  await page.getByRole('button', { name: 'Encryption: Reset' }).click();
  await expect(page.getByText(/Every other device stops syncing until you enter the new passphrase on it/)).toBeVisible();
  await enterNewPassphrase(page, RESET_PASSPHRASE, 'Reset encryption');
  const shown = page.locator('.recovery-key');
  await expect(shown).toHaveText(RECOVERY_KEY, ARGON2);
  expect(await shown.innerText()).not.toBe(recoveryKey);

  await openPages(second.context, ['offline']);
  await sendWindow(second.worker);
  await expect(async () => {
    await second.worker.evaluate(() => (globalThis as any).savetabTest.sync());
    await expect(syncCard(other)).toContainText(/reset on another device/, { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await other.getByLabel('Passphrase').fill(PASSPHRASE);
  await other.getByRole('button', { name: 'Turn sync back on' }).click();
  await expect(alert(other)).toHaveText('That passphrase does not open this account.', ARGON2);
  await other.getByLabel('Passphrase').fill(RESET_PASSPHRASE);
  await other.getByRole('button', { name: 'Turn sync back on' }).click();
  await expect(syncCard(other).getByRole('heading', { name: 'Enter the new passphrase' })).toHaveCount(0, ARGON2);

  await expectTabs(second, ['Page offline', 'Page before']);
  await expectTabs(first, ['Page offline', 'Page before']);
});

test('a removed device keeps its list, and signing in again uploads what it stored meanwhile', async ({
  first,
  second,
  server,
}) => {
  const { page } = await createAccount(first, server);
  const other = await joinAccount(second, server, 'second');
  await openPages(first.context, ['before']);
  await sendWindow(first.worker);
  await expectTabs(second, ['Page before']);

  await openDevices(page);
  await expect(page.locator('.device')).toHaveCount(2, { timeout: 10_000 });
  await page.locator('.device', { hasText: 'second' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.device')).toHaveText([/^first\s*This device/]);
  await expect(async () => {
    await second.worker.evaluate(() => (globalThis as any).savetabTest.sync());
    await expect(syncCard(other)).toContainText(/The server signed this device out/, { timeout: 500 });
  }).toPass({ timeout: 15_000 });

  await openPages(second.context, ['meanwhile']);
  await sendWindow(second.worker);
  await other.bringToFront();
  await syncCard(other).getByRole('button', { name: 'Sign in again' }).click();
  await other.getByLabel('Passphrase').fill(PASSPHRASE);
  await other.getByRole('button', { name: 'Turn on sync' }).click();
  await expect(syncCard(other).getByRole('heading', { name: 'Synced' })).toBeVisible(ARGON2);

  await expectTabs(second, ['Page meanwhile', 'Page before']);
  await expectTabs(first, ['Page meanwhile', 'Page before']);
});

test('signing out leaves the account and offers to sign in', async ({ first, server }) => {
  const { page } = await createAccount(first, server);
  await openDevices(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(syncCard(page).getByRole('heading', { name: 'Use on several devices' })).toBeVisible();
  await expect(syncCard(page).getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('the recovery key stays through a visit to the list, and leaving the page asks first', async ({ first, server }) => {
  const page = await signIn(first, server, 'first');
  await enterNewPassphrase(page, PASSPHRASE, 'Turn on sync');
  const shown = page.locator('.recovery-key');
  await expect(shown).toHaveText(RECOVERY_KEY, ARGON2);
  const key = await shown.innerText();

  await page.getByRole('button', { name: 'Unsorted', exact: true }).click();
  await expect(shown).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(shown).toHaveText(key);

  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await page.reload();
  expect(asked).toEqual(['beforeunload']);
  await expect(page.getByText('Devices and encryption')).toBeVisible();
  await expect(shown).toHaveCount(0);

  await page.reload();
  expect(asked).toHaveLength(1);
});

/** The ids of the open browser windows. Playwright shows no page for a login window that has not loaded. */
const windowIds = (p: Profile) => p.worker.evaluate(async () => (await chrome.windows.getAll()).map((w) => w.id!));

/** A server whose login page stays open until the test says so, then ends with a redirect that carries a code. */
async function slowLogin() {
  const calls: string[] = [];
  let finish = () => {};
  const http = createServer((req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    calls.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/answer') {
      finish = () => res.writeHead(200).end();
      return;
    }
    if (url.pathname !== '/v2/authorizations') return void res.writeHead(500).end();
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.search = new URLSearchParams({ code: 'late', state: url.searchParams.get('state')! }).toString();
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<title>Login</title><script>fetch('/answer').then(() => location.replace('${back.href}'))</script>`);
  });
  await new Promise<void>((done) => void http.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    calls,
    finish: () => finish(),
    stop: () => {
      http.closeAllConnections();
      http.close();
    },
  };
}

test('the header signs in at once, and a canceled sign-in makes no device when its window ends later', async ({ first }) => {
  const login = await slowLogin();
  await first.worker.evaluate((url) => chrome.storage.local.set({ e2eSyncServer: url }), login.url);
  const page = first.list;
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click();
  await expect(syncCard(page).getByRole('heading', { name: 'Continue in the sign-in window' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Signing in' })).toBeVisible();
  await expect.poll(() => login.calls).toEqual(['GET /v2/authorizations', 'GET /answer']);
  await expect.poll(() => windowIds(first)).toHaveLength(2);

  await syncCard(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(syncCard(page).getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(alert(page)).toHaveCount(0);

  login.finish();
  // The browser closes the login window once the redirect lands.
  await expect.poll(() => windowIds(first)).toHaveLength(1);
  // The page would trade the code for tokens before it runs this request.
  await page.evaluate((url) => fetch(url, { mode: 'no-cors' }), `${login.url}/last`);
  expect(login.calls).toEqual(['GET /v2/authorizations', 'GET /answer', 'GET /last']);
  await expect(syncCard(page).getByRole('heading', { name: 'Use on several devices' })).toBeVisible();
  login.stop();
});

test('a sign-in window closed by the user says so and offers to sign in again', async ({ first }) => {
  const login = await slowLogin();
  await first.worker.evaluate((url) => chrome.storage.local.set({ e2eSyncServer: url }), login.url);
  const page = first.list;
  const before = await windowIds(first);
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click();
  const opened = async () => (await windowIds(first)).filter((id) => !before.includes(id));
  await expect.poll(opened).toHaveLength(1);
  await first.worker.evaluate((id) => chrome.windows.remove(id), (await opened())[0]!);
  await expect(alert(page)).toHaveText('The sign-in did not finish.');
  await expect(syncCard(page).getByRole('button', { name: 'Sign in' })).toBeVisible();
  login.stop();
});
