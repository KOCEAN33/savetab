<script lang="ts">
  import { t } from '@/lib/i18n';

  const url = new URLSearchParams(location.search).get('url') ?? '';
  let copied = $state(false);

  async function copy() {
    await navigator.clipboard.writeText(url);
    copied = true;
  }
</script>

<main class="placeholder">
  <div class="placeholder-card">
    <p>{t('placeholderMessage')}</p>
    <div class="placeholder-line">
      <input type="text" readonly aria-label={t('placeholderAddress')} value={url} />
      <button class="button button-primary" onclick={copy}>{copied ? t('copied') : t('copy')}</button>
    </div>
  </div>
</main>
