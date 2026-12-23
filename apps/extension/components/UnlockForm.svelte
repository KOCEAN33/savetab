<script lang="ts">
  import type { Unlock } from '@/lib/account-flow.svelte';
  import { t } from '@/lib/i18n';

  let {
    title,
    text,
    submit,
    busy,
    error,
    onunlock,
    oncancel,
  }: {
    /** The heading and the line under it while the form asks for the passphrase. */
    title: string;
    text: string;
    submit: string;
    busy: boolean;
    error: string | undefined;
    onunlock: (typed: Unlock) => void;
    oncancel?: () => void;
  } = $props();

  let kind = $state<Unlock['with']>('passphrase');
  let typed = $state('');
</script>

<div role="status">
  <h2>{kind === 'passphrase' ? title : t('syncRecoveryTitle')}</h2>
  <p>{kind === 'passphrase' ? text : t('syncJoinRecoveryIntro')}</p>
</div>
<form
  class="sync-form"
  onsubmit={(e) => {
    e.preventDefault();
    onunlock({ with: kind, text: typed });
  }}
>
  {#if kind === 'passphrase'}
    <label>
      {t('syncPassphrase')}
      <input type="password" autocomplete="current-password" bind:value={typed} {@attach (el) => el.focus()} />
    </label>
  {:else}
    <label>
      {t('syncRecoveryKey')}
      <input
        type="text"
        class="recovery-key"
        autocomplete="off"
        spellcheck="false"
        bind:value={typed}
        {@attach (el) => el.focus()}
      />
    </label>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <p class="sync-actions">
    <button class="button button-primary" type="submit" disabled={busy || !typed.trim()}>{submit}</button>
    <button
      class="button"
      type="button"
      disabled={busy}
      onclick={() => {
        kind = kind === 'passphrase' ? 'recovery' : 'passphrase';
        typed = '';
      }}>{kind === 'passphrase' ? t('syncUseRecoveryKey') : t('syncUsePassphrase')}</button
    >
    {#if oncancel}<button class="button" type="button" disabled={busy} onclick={oncancel}>{t('cancel')}</button>{/if}
  </p>
</form>
