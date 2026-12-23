<script lang="ts">
  import { liveQuery } from 'dexie';
  import { untrack } from 'svelte';
  import { listDevices, PASSPHRASE_LENGTH, type Device } from '@/lib/account';
  import { flow } from '@/lib/account-flow.svelte';
  import { syncAccount, type SyncAccount } from '@/lib/db';
  import { t } from '@/lib/i18n';
  import { signIn } from '@/lib/route.svelte';
  import { readSyncState, STOPPED } from '@/lib/sync-state';
  import { restingText, stateLabel, stoppedText } from '@/lib/sync-text';
  import DevicesPanel from './DevicesPanel.svelte';
  import NewPassphraseForm from './NewPassphraseForm.svelte';
  import RecoveryKeyCard from './RecoveryKeyCard.svelte';
  import UnlockForm from './UnlockForm.svelte';

  /** How often the page asks the server for the device list. */
  const REFRESH_MS = 3000;

  const account = liveQuery(syncAccount);
  const sync = liveQuery(readSyncState);

  $effect(() => {
    if (!signIn.asked) return;
    signIn.asked = false;
    untrack(() => void flow.signIn());
  });

  // One account per device id: tokens change under it, and `client` reads the stored ones itself.
  // The server lists nothing to a device it signed out.
  const listed = $derived($sync?.kind === 'signedOut' ? undefined : $account?.deviceId);
  let devices = $state<Device[]>([]);
  $effect(() => {
    if (!listed) return;
    const current = $state.snapshot(untrack(() => $account)) as SyncAccount;
    const load = () => {
      // A failure here shows as the sync state once the next cycle fails the same way.
      void listDevices(current).then((d) => (devices = d), console.warn);
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      clearInterval(timer);
      devices = [];
    };
  });
  const thisDevice = $derived(devices.find((d) => d.current)?.name);

  let naming = $state(false);

  /** The card asks for something or shows the recovery key, so the rows under it wait. */
  const asking = $derived(flow.step !== undefined || flow.madeKey !== undefined);
  const stopped = $derived($sync !== undefined && !asking && STOPPED.has($sync.kind));
</script>

{#snippet failure()}
  {#if flow.errorAt('card')}<p role="alert">{flow.errorAt('card')}</p>{/if}
{/snippet}

{#if $sync}
  <section class="sync-card" class:stopped aria-label={t('syncTitle')}>
    {#if flow.madeKey}
      {#key flow.madeKey}<RecoveryKeyCard value={flow.madeKey} onsaved={() => flow.keySaved()} />{/key}
    {:else if flow.step === 'waiting'}
      <div role="status">
        <h2>{t('syncWaitTitle')}</h2>
        <p>{t('syncWaitText')}</p>
      </div>
      <p class="sync-actions"><button class="button" onclick={() => flow.cancel()}>{t('cancel')}</button></p>
    {:else if flow.step === 'create'}
      <h2>{t('syncCreateTitle')}</h2>
      <p>{t('syncCreateIntro', PASSPHRASE_LENGTH)}</p>
      <NewPassphraseForm
        submit={t('syncTurnOn')}
        busy={flow.busy}
        error={flow.errorAt('card')}
        onsubmit={(typed, repeated) => flow.create(typed, repeated)}
        oncancel={() => flow.cancel()}
      />
    {:else if flow.step === 'join'}
      <UnlockForm
        title={t('syncJoinTitle')}
        text={t('syncJoinIntro')}
        submit={t('syncTurnOn')}
        busy={flow.busy}
        error={flow.errorAt('card')}
        onunlock={(typed) => flow.unlock(typed)}
        oncancel={() => flow.cancel()}
      />
    {:else if $sync.kind === 'rejoin'}
      <UnlockForm
        title={t('syncEnterPassphrase')}
        text={t('syncRejoinText')}
        submit={t('syncTurnBackOn')}
        busy={flow.busy}
        error={flow.errorAt('card')}
        onunlock={(typed) => $account && flow.unlock(typed, $account)}
      />
    {:else if stopped}
      <div role="status">
        <h2>{stateLabel($sync)}</h2>
        <p>{stoppedText($sync).text}</p>
        {#if $sync.status?.status && $sync.kind === 'down'}
          <p>{t('syncServerError', { status: $sync.status.status })}</p>
        {/if}
      </div>
      {@render failure()}
      <p class="sync-actions">
        <button
          class="button"
          disabled={flow.busy}
          onclick={() => ($sync.kind === 'signedOut' ? flow.signIn() : flow.retry())}>{stoppedText($sync).action}</button
        >
      </p>
    {:else if $sync.kind === 'out'}
      <h2>{t('syncOfferTitle')}</h2>
      <p>{t('syncOfferText')}</p>
      {@render failure()}
      <form
        class="sync-actions"
        onsubmit={(e) => {
          e.preventDefault();
          void flow.signIn();
        }}
      >
        <button class="button button-primary" type="submit">{t('syncSignIn')}</button>
        {#if naming}
          <label>
            {t('syncDeviceName')}
            <input type="text" bind:value={flow.deviceName} {@attach (el) => el.focus()} />
          </label>
        {:else}
          <button class="link-button meta" type="button" onclick={() => (naming = true)}
            >{t('syncDeviceNamed', { name: flow.deviceName })}</button
          >
        {/if}
      </form>
    {:else if flow.offerPassphrase && $account}
      <h2>{t('syncSetPassphrase')}</h2>
      <p>{t('syncSetPassphraseOffer')}</p>
      <NewPassphraseForm
        submit={t('syncSavePassphrase')}
        busy={flow.busy}
        error={flow.errorAt('card')}
        cancel={t('syncNotNow')}
        onsubmit={(typed, repeated) => $account && flow.savePassphrase('card', $account, typed, repeated)}
        oncancel={() => (flow.offerPassphrase = false)}
      />
    {:else}
      <div role="status">
        <h2>{stateLabel($sync)}</h2>
        <p class="sync-rest">
          {flow.passphraseSaved ? t('syncPassphraseSaved') : restingText($sync)}
          {#if thisDevice && !flow.passphraseSaved}{t('syncThisDeviceIs', { name: thisDevice })}{/if}
        </p>
      </div>
    {/if}
  </section>

  {#if $account && !asking}
    <DevicesPanel account={$account} kind={$sync.kind} bind:devices />
  {/if}
{/if}
