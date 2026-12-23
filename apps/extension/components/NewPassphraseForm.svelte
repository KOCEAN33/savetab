<script lang="ts">
  import { t } from '@/lib/i18n';

  let {
    submit,
    busy,
    error,
    cancel = t('cancel'),
    onsubmit,
    oncancel,
  }: {
    submit: string;
    busy: boolean;
    error: string | undefined;
    cancel?: string;
    onsubmit: (passphrase: string, repeated: string) => void;
    oncancel: () => void;
  } = $props();

  let passphrase = $state('');
  let repeated = $state('');
</script>

<form
  class="sync-form"
  onsubmit={(e) => {
    e.preventDefault();
    onsubmit(passphrase, repeated);
  }}
>
  <label>
    {t('syncPassphrase')}
    <input type="password" autocomplete="new-password" bind:value={passphrase} {@attach (el) => el.focus()} />
  </label>
  <label>
    {t('syncPassphraseConfirm')}
    <input type="password" autocomplete="new-password" bind:value={repeated} />
  </label>
  {#if error}<p role="alert">{error}</p>{/if}
  <p class="sync-actions">
    <button class="button button-primary" type="submit" disabled={busy || !passphrase || !repeated}>{submit}</button>
    <button class="button" type="button" disabled={busy} onclick={oncancel}>{cancel}</button>
  </p>
</form>
