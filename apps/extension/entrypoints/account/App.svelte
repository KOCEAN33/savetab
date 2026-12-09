<script lang="ts">
  import { liveQuery } from 'dexie';
  import { browser } from 'wxt/browser';
  import { PASSPHRASE_MAX_LENGTH, PASSPHRASE_MIN_LENGTH } from '@savetab/core/passphrase';
  import {
    accountErrorCode,
    AccountError,
    accountHasKey,
    changePassphrase,
    createAccountKey,
    joinByPassphrase,
    joinByRecoveryKey,
    listDevices,
    logIn,
    newRecoveryKey,
    resetEncryption,
    revokeDevice,
    signOut,
    type AccountErrorCode,
    type Device,
  } from '@/lib/account';
  import { syncAccount, syncStatus, type SyncAccount } from '@/lib/db';
  import { shortDate, t } from '@/lib/i18n';
  import type { Login } from '@/lib/sync';

  /** How often the page asks the server for the device list. */
  const REFRESH_MS = 3000;
  const OS_NAMES: Record<string, string> = { mac: 'macOS', win: 'Windows', linux: 'Linux', cros: 'ChromeOS', android: 'Android' };
  const ERROR_TEXT = {
    loginFailed: 'syncErrLoginFailed',
    wrongPassphrase: 'syncErrWrongPassphrase',
    wrongRecoveryKey: 'syncErrWrongRecoveryKey',
    passphraseLength: 'syncErrPassphraseLength',
    passphraseMismatch: 'syncErrPassphraseMismatch',
    serverFailed: 'syncErrServerFailed',
  } as const;
  const LENGTH = { min: PASSPHRASE_MIN_LENGTH, max: PASSPHRASE_MAX_LENGTH };

  // null once the database has answered that the device has no account.
  const account = liveQuery(async () => (await syncAccount()) ?? null);
  const status = liveQuery(syncStatus);

  let deviceName = $state('');
  void browser.runtime.getPlatformInfo().then(({ os }) => {
    deviceName = `${import.meta.env.FIREFOX ? 'Firefox' : 'Chrome'}, ${OS_NAMES[os] ?? os}`;
  });

  /** Logged in but not joined: `create` when the account has no key yet, `join` when another device made it. */
  let login = $state<{ login: Login; step: 'create' | 'join' }>();
  let unlockWith = $state<'passphrase' | 'recovery'>('passphrase');
  let passphrase = $state('');
  let confirmed = $state('');
  let typedKey = $state('');
  /** A recovery key made on this device. It lives only in this page, so it shows once. */
  let madeKey = $state<string>();
  let copied = $state(false);
  /** Joined by the recovery key, so the user may no longer know the passphrase. */
  let offerPassphrase = $state(false);
  /** The joined device's form that is open. */
  let task = $state<'passphrase' | 'reset'>();
  let passphraseSaved = $state(false);
  let devices = $state<Device[]>([]);
  let busy = $state(false);
  let error = $state<AccountErrorCode>();

  async function run(step: () => Promise<void>) {
    error = undefined;
    passphraseSaved = false;
    busy = true;
    try {
      await step();
    } catch (err) {
      console.warn(err);
      error = accountErrorCode(err);
    } finally {
      busy = false;
    }
  }

  function clearFields() {
    passphrase = '';
    confirmed = '';
    typedKey = '';
  }

  /** The passphrase typed twice. */
  function newPassphrase(): string {
    if (passphrase !== confirmed) throw new AccountError('passphraseMismatch');
    return passphrase;
  }

  const signIn = () =>
    run(async () => {
      const made = await logIn(deviceName);
      login = { login: made, step: (await accountHasKey(made)) ? 'join' : 'create' };
    });

  const create = (target: Login) =>
    run(async () => {
      madeKey = await createAccountKey(target, newPassphrase());
      copied = false;
      login = undefined;
      clearFields();
    });

  const unlock = (target: Login) =>
    run(async () => {
      if (unlockWith === 'passphrase') {
        await joinByPassphrase(target, passphrase);
      } else {
        await joinByRecoveryKey(target, typedKey);
        offerPassphrase = true;
      }
      login = undefined;
      unlockWith = 'passphrase';
      clearFields();
    });

  const savePassphrase = (current: SyncAccount) =>
    run(async () => {
      await changePassphrase(current, newPassphrase());
      task = undefined;
      offerPassphrase = false;
      passphraseSaved = true;
      clearFields();
    });

  const reset = (current: SyncAccount) =>
    run(async () => {
      madeKey = await resetEncryption(current, newPassphrase());
      copied = false;
      task = undefined;
      offerPassphrase = false;
      clearFields();
    });

  const closeTask = () => {
    task = undefined;
    clearFields();
  };

  const makeRecoveryKey = (current: SyncAccount) =>
    run(async () => {
      madeKey = await newRecoveryKey(current);
      copied = false;
    });

  async function copyKey() {
    await navigator.clipboard.writeText(madeKey!);
    copied = true;
  }

  // One account per page load: tokens change under it, and `client` reads the stored ones itself.
  const joined = $derived($account?.deviceId);
  $effect(() => {
    if (!joined) return;
    const current = $state.snapshot($account) as SyncAccount;
    const load = () => {
      // A failure here shows as the sync status once the next cycle fails the same way.
      void listDevices(current).then((d) => (devices = d), console.warn);
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  });

  const time = (ms: number) => new Date(ms).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
</script>

{#snippet unlockForm(target: Login, cancel?: () => void)}
  <form
    onsubmit={(e) => {
      e.preventDefault();
      void unlock(target);
    }}
  >
    {#if unlockWith === 'passphrase'}
      <label class="field">
        {t('syncPassphrase')}
        <input type="password" autocomplete="current-password" bind:value={passphrase} />
      </label>
    {:else}
      <label class="field">
        {t('syncRecoveryKey')}
        <input type="text" class="recovery-key" autocomplete="off" spellcheck="false" bind:value={typedKey} />
      </label>
    {/if}
    <p class="actions">
      <button
        class="button button-primary"
        type="submit"
        disabled={busy || (unlockWith === 'passphrase' ? !passphrase : !typedKey.trim())}>{t('syncJoin')}</button
      >
      <button
        class="button"
        type="button"
        disabled={busy}
        onclick={() => {
          unlockWith = unlockWith === 'passphrase' ? 'recovery' : 'passphrase';
          error = undefined;
        }}>{unlockWith === 'passphrase' ? t('syncUseRecoveryKey') : t('syncUsePassphrase')}</button
      >
      {#if cancel}<button class="button" type="button" onclick={cancel}>{t('cancel')}</button>{/if}
    </p>
  </form>
{/snippet}

{#snippet passphraseForm(submit: string, look: 'button-primary' | 'button-danger', onsubmit: () => void, cancel?: () => void)}
  <form
    onsubmit={(e) => {
      e.preventDefault();
      onsubmit();
    }}
  >
    <label class="field">
      {t('syncPassphrase')}
      <input type="password" autocomplete="new-password" bind:value={passphrase} />
    </label>
    <label class="field">
      {t('syncPassphraseConfirm')}
      <input type="password" autocomplete="new-password" bind:value={confirmed} />
    </label>
    <p class="actions">
      <button class="button {look}" type="submit" disabled={busy || !passphrase || !confirmed}>{submit}</button>
      {#if cancel}<button class="button" type="button" onclick={cancel}>{t('cancel')}</button>{/if}
    </p>
  </form>
{/snippet}

<main>
  <header class="page-header">
    <h1 class="page-total">{t('syncTitle')}</h1>
    <nav class="page-nav"><a class="link-button" href={browser.runtime.getURL('/onetab.html')}>{t('backToSavetab')}</a></nav>
  </header>

  {#if error}<p class="notice" role="alert">{t(ERROR_TEXT[error], LENGTH)}</p>{/if}

  {#if $account}
    {#if madeKey}
      <section class="notice" aria-label={t('syncRecoveryKey')}>
        <p>{t('syncRecoveryShown')}</p>
        <code class="recovery-key shown-key"
          >{#each madeKey.split('-') as group, i (i)}<span>{group}{i < 12 ? '-' : ''}</span>{/each}</code
        >
        <p class="actions">
          <button class="button button-primary" onclick={() => (madeKey = undefined)}>{t('syncRecoverySaved')}</button>
          <button class="button" onclick={copyKey}>{copied ? t('copied') : t('copy')}</button>
        </p>
      </section>
    {/if}

    <p role="status">
      {#if passphraseSaved}
        {t('syncPassphraseSaved')}
      {:else if !$status}
        {t('syncStatusNever')}
      {:else if $status.error === 'signedOut'}
        {t('syncStatusSignedOut')}
      {:else if $status.error === 'rejoin'}
        {t('syncStatusRejoin')}
      {:else if $status.error === 'unreachable'}
        {t('syncStatusUnreachable', { date: time($status.at) })}
      {:else if $status.error && $status.status}
        {t('syncStatusServerError', { date: time($status.at), status: $status.status })}
      {:else if $status.error}
        {t('syncStatusFailed', { date: time($status.at) })}
      {:else}
        {t('syncStatusOk', { date: time($status.at) })}
      {/if}
    </p>
    <p class="meta">{$account.serverUrl}</p>

    {#if $status?.error === 'rejoin'}
      {@render unlockForm($account)}
    {:else}
      {#if offerPassphrase && !task}
        <section class="notice">
          <p>{t('syncSetPassphraseOffer')}</p>
          <p class="actions">
            <button class="button button-primary" onclick={() => (task = 'passphrase')}>{t('syncSetPassphrase')}</button>
            <button class="button" onclick={() => (offerPassphrase = false)}>{t('syncNotNow')}</button>
          </p>
        </section>
      {/if}

      <h2 class="section-title">{t('syncEncryption')}</h2>
      {#if task === 'passphrase'}
        {@render passphraseForm(t('syncSavePassphrase'), 'button-primary', () => savePassphrase($account), closeTask)}
      {:else if task === 'reset'}
        <p>{t('syncResetWarning')}</p>
        {@render passphraseForm(t('syncReset'), 'button-danger', () => reset($account), closeTask)}
      {:else}
        <p class="actions">
          <button class="button" disabled={busy} onclick={() => (task = 'passphrase')}>{t('syncChangePassphrase')}</button>
          <button class="button" disabled={busy} onclick={() => makeRecoveryKey($account)}>{t('syncNewRecoveryKey')}</button>
          <button class="button" disabled={busy} onclick={() => (task = 'reset')}>{t('syncReset')}</button>
        </p>
      {/if}
    {/if}

    <h2 class="section-title">{t('syncDevices')}</h2>
    {#each devices as device (device.id)}
      <div class="row device">
        <span>{device.name}</span>
        <span class="meta">{t('syncDeviceAdded', { date: shortDate(device.createdAt) })}</span>
        {#if device.current}
          <span class="meta">{t('syncThisDevice')}</span>
        {:else}
          <button
            class="link-button"
            disabled={busy}
            onclick={() =>
              run(async () => {
                await revokeDevice($account, device.id);
                devices = devices.filter((d) => d.id !== device.id);
              })}>{t('remove')}</button
          >
        {/if}
      </div>
    {/each}

    <p class="actions">
      <button class="button" disabled={busy} onclick={() => run(() => signOut($account))}>{t('syncSignOut')}</button>
    </p>
  {:else if login?.step === 'create'}
    <p>{t('syncCreateIntro', LENGTH)}</p>
    {@render passphraseForm(t('syncCreate'), 'button-primary', () => create(login!.login), () => location.reload())}
  {:else if login}
    <p>{unlockWith === 'passphrase' ? t('syncJoinIntro') : t('syncJoinRecoveryIntro')}</p>
    {@render unlockForm(login.login, () => location.reload())}
  {:else if $account === null}
    <p>{t('syncIntro')}</p>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void signIn();
      }}
    >
      <label class="field">
        {t('syncDeviceName')}
        <input type="text" bind:value={deviceName} />
      </label>
      <p class="actions">
        <button class="button button-primary" type="submit" disabled={busy || !deviceName.trim()}
          >{t('syncSignIn')}</button
        >
      </p>
    </form>
  {/if}
</main>
