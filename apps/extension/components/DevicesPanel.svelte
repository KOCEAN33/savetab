<script lang="ts">
  import type { Device } from '@/lib/account';
  import { flow } from '@/lib/account-flow.svelte';
  import type { SyncAccount } from '@/lib/db';
  import { shortDate, t } from '@/lib/i18n';
  import type { SyncKind } from '@/lib/sync-state';
  import NewPassphraseForm from './NewPassphraseForm.svelte';

  let {
    account,
    kind,
    devices = $bindable(),
  }: {
    account: SyncAccount;
    kind: SyncKind;
    /** Empty until the server answers, and while it does not. */
    devices: Device[];
  } = $props();

  let task = $state<'passphrase' | 'reset'>();

  /** This device can sign out with no answer from the server, so its row is always there. */
  const rows = $derived<Device[]>(
    devices.some((d) => d.current)
      ? devices
      : [{ id: account.deviceId, name: '', createdAt: 0, current: true }, ...devices],
  );
  /** Only a device that holds the account's key can wrap it again. */
  const holdsKey = $derived(kind !== 'signedOut' && kind !== 'rejoin');

  async function finish(done: Promise<boolean>) {
    if (await done) task = undefined;
  }
</script>

{#snippet action(label: string, words: string, run: () => void)}
  <button class="link-button" aria-label={`${label}: ${words}`} disabled={flow.busy} onclick={run}>{words}</button>
{/snippet}

<details class="disclosure">
  <summary>{t('syncDevicesAndKeys')}</summary>
  {#if flow.errorAt('details') && !task}<p role="alert">{flow.errorAt('details')}</p>{/if}

  {#each rows as device (device.id)}
    <div class="setting device">
      <span>
        <span>{device.name || t('syncThisDevice')}</span>
        {#if device.name && device.current}<span class="meta">{t('syncThisDevice')}</span>{/if}
        {#if device.name}<span class="meta">{t('syncDeviceAdded', { date: shortDate(device.createdAt) })}</span>{/if}
      </span>
      {#if device.current}
        {@render action(device.name || t('syncThisDevice'), t('syncSignOut'), () => void flow.signOut(account))}
      {:else}
        {@render action(device.name, t('remove'), async () => {
          if (await flow.removeDevice(account, device.id)) devices = devices.filter((d) => d.id !== device.id);
        })}
      {/if}
    </div>
  {/each}

  {#if holdsKey}
    {#if task === 'passphrase'}
      <div class="setting-open">
        <h3>{t('syncChangePassphrase')}</h3>
        <NewPassphraseForm
          submit={t('syncSavePassphrase')}
          busy={flow.busy}
          error={flow.errorAt('details')}
          onsubmit={(typed, repeated) => finish(flow.savePassphrase('details', account, typed, repeated))}
          oncancel={() => (task = undefined)}
        />
      </div>
    {:else}
      <div class="setting">
        <span>{t('syncPassphrase')}</span>
        {@render action(t('syncPassphrase'), t('change'), () => (task = 'passphrase'))}
      </div>
    {/if}
    <div class="setting">
      <span>{t('syncRecoveryKey')}</span>
      {@render action(t('syncRecoveryKey'), t('syncNewRecoveryKey'), () => void flow.makeRecoveryKey(account))}
    </div>
    {#if task === 'reset'}
      <div class="setting-open">
        <h3>{t('syncReset')}</h3>
        <p>{t('syncResetWarning')}</p>
        <NewPassphraseForm
          submit={t('syncReset')}
          busy={flow.busy}
          error={flow.errorAt('details')}
          onsubmit={(typed, repeated) => finish(flow.reset(account, typed, repeated))}
          oncancel={() => (task = undefined)}
        />
      </div>
    {:else}
      <div class="setting">
        <span>{t('syncEncryption')}</span>
        {@render action(t('syncEncryption'), t('reset'), () => (task = 'reset'))}
      </div>
    {/if}
  {/if}
  <div class="setting">
    <span>{t('syncServer')}</span>
    <span class="meta">{account.serverUrl}</span>
  </div>
</details>
