import { browser } from 'wxt/browser';
import {
  accountErrorCode,
  AccountError,
  accountHasKey,
  changePassphrase,
  createAccountKey,
  joinByPassphrase,
  joinByRecoveryKey,
  logIn,
  newRecoveryKey,
  PASSPHRASE_LENGTH,
  resetEncryption,
  revokeDevice,
  signOut,
  type AccountErrorCode,
} from './account';
import type { SyncAccount } from './db';
import { t } from './i18n';
import { signIn } from './route.svelte';
import type { Login } from './sync';
import { syncNow } from './sync-state';

const OS_NAMES: Record<string, string> = { mac: 'macOS', win: 'Windows', linux: 'Linux', cros: 'ChromeOS', android: 'Android' };

const ERROR_TEXT = {
  loginFailed: 'syncErrLoginFailed',
  wrongPassphrase: 'syncErrWrongPassphrase',
  wrongRecoveryKey: 'syncErrWrongRecoveryKey',
  passphraseLength: 'syncErrPassphraseLength',
  passphraseMismatch: 'syncErrPassphraseMismatch',
  serverFailed: 'syncErrServerFailed',
} as const;

/** What the user typed to open the account: its passphrase, or the recovery key. */
export type Unlock = { with: 'passphrase' | 'recovery'; text: string };

/** Where a failure shows: on the sync card, or among the devices and encryption rows. */
type Place = 'card' | 'details';

const warnOfLoss = (e: BeforeUnloadEvent) => e.preventDefault();

function twice(passphrase: string, repeated: string): string {
  if (passphrase !== repeated) throw new AccountError('passphraseMismatch');
  return passphrase;
}

/**
 * The sign-in under way and what its steps leave to show. It belongs to the page and not to the
 * settings screen, so a visit to the list in between loses neither a login nor a recovery key.
 */
class AccountFlow {
  /** `create` when the account has no key yet, `join` when another device made it. */
  step = $state<'waiting' | 'create' | 'join'>();
  /** A recovery key made on this device. Nothing stores it, so it shows once, until the user confirms. */
  madeKey = $state<string>();
  /** Joined by the recovery key, so the user may no longer know the passphrase. */
  offerPassphrase = $state(false);
  passphraseSaved = $state(false);
  busy = $state(false);
  error = $state<{ at: Place; code: AccountErrorCode }>();
  deviceName = $state('');

  #login: Login | undefined;
  #attempt = new AbortController();
  /** The name a device takes unless the user types one. */
  #defaultName = browser.runtime.getPlatformInfo().then(({ os }) => {
    const name = `${import.meta.env.FIREFOX ? 'Firefox' : 'Chrome'}, ${OS_NAMES[os] ?? os}`;
    this.deviceName ||= name;
    return name;
  });

  errorAt(place: Place): string | undefined {
    return this.error?.at === place ? t(ERROR_TEXT[this.error.code], PASSPHRASE_LENGTH) : undefined;
  }

  /** Run one step, and answer whether it succeeded. */
  async #run(at: Place, step: () => Promise<void>): Promise<boolean> {
    this.error = undefined;
    this.passphraseSaved = false;
    this.busy = true;
    try {
      await step();
      return true;
    } catch (err) {
      console.warn(err);
      this.error = { at, code: accountErrorCode(err) };
      return false;
    } finally {
      this.busy = false;
    }
  }

  #goTo(step: AccountFlow['step'], login?: Login): void {
    this.step = step;
    this.#login = login;
    signIn.underway = step !== undefined;
  }

  #showKey(key: string): void {
    this.madeKey = key;
    addEventListener('beforeunload', warnOfLoss);
  }

  keySaved(): void {
    this.madeKey = undefined;
    removeEventListener('beforeunload', warnOfLoss);
  }

  /**
   * Open the login window. A device the server signed out signs in the same way: its old account
   * stays stored, so its state and its waiting changes stay too, until the join replaces it.
   */
  async signIn(): Promise<void> {
    if (this.step) return;
    const attempt = new AbortController();
    this.#attempt = attempt;
    this.error = undefined;
    this.#goTo('waiting');
    let login: Login | undefined;
    try {
      const name = await this.#defaultName;
      login = await logIn(this.deviceName.trim() || name, attempt.signal);
      const step = (await accountHasKey(login)) ? 'join' : 'create';
      attempt.signal.throwIfAborted();
      this.#goTo(step, login);
    } catch (err) {
      if (login) void forget(login);
      if (attempt.signal.aborted) return;
      console.warn(err);
      this.#goTo(undefined);
      this.error = { at: 'card', code: accountErrorCode(err) };
    }
  }

  cancel(): void {
    this.#attempt.abort();
    if (this.#login) void forget(this.#login);
    this.#goTo(undefined);
    this.error = undefined;
  }

  create(passphrase: string, repeated: string): Promise<boolean> {
    return this.#run('card', async () => {
      this.#showKey(await createAccountKey(this.#login!, twice(passphrase, repeated)));
      this.#goTo(undefined);
    });
  }

  /** Open the account for the login under way, or for the joined `account` after a reset on another device. */
  unlock({ with: kind, text }: Unlock, account?: SyncAccount): Promise<boolean> {
    return this.#run('card', async () => {
      const login = account ?? this.#login!;
      if (kind === 'passphrase') await joinByPassphrase(login, text);
      else await joinByRecoveryKey(login, text);
      this.offerPassphrase = kind === 'recovery';
      if (!account) this.#goTo(undefined);
    });
  }

  savePassphrase(at: Place, account: SyncAccount, passphrase: string, repeated: string): Promise<boolean> {
    return this.#run(at, async () => {
      await changePassphrase(account, twice(passphrase, repeated));
      this.offerPassphrase = false;
      this.passphraseSaved = true;
    });
  }

  reset(account: SyncAccount, passphrase: string, repeated: string): Promise<boolean> {
    return this.#run('details', async () => {
      this.#showKey(await resetEncryption(account, twice(passphrase, repeated)));
      this.offerPassphrase = false;
    });
  }

  makeRecoveryKey(account: SyncAccount): Promise<boolean> {
    return this.#run('details', async () => this.#showKey(await newRecoveryKey(account)));
  }

  removeDevice(account: SyncAccount, id: string): Promise<boolean> {
    return this.#run('details', () => revokeDevice(account, id));
  }

  signOut(account: SyncAccount): Promise<boolean> {
    return this.#run('details', async () => {
      await signOut(account);
      this.offerPassphrase = false;
    });
  }

  retry(): Promise<boolean> {
    return this.#run('card', syncNow);
  }
}

/** Take back a login that will not join, so the account does not list a device nobody uses. */
const forget = (login: Login) => revokeDevice(login, login.deviceId).catch((err: unknown) => console.warn('cancel', err));

export const flow = new AccountFlow();
