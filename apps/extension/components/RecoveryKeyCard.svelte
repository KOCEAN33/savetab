<script lang="ts">
  import { t } from '@/lib/i18n';

  let { value, onsaved }: { value: string; onsaved: () => void } = $props();

  let copied = $state(false);
  async function copy() {
    await navigator.clipboard.writeText(value);
    copied = true;
  }
</script>

<h2 tabindex="-1" {@attach (el) => el.focus()}>{t('syncRecoverySave')}</h2>
<p>{t('syncRecoveryShown')}</p>
<!-- Each group is its own span, so the key wraps between groups and copies as one line. -->
<code class="recovery-key shown-key"
  >{#each value.split('-') as group, i (i)}<span>{group}{i < 12 ? '-' : ''}</span><wbr />{/each}</code
>
<p class="sync-actions">
  <button class="button" onclick={copy}>{copied ? t('copied') : t('copy')}</button>
  <button class="button button-primary" onclick={onsaved}>{t('syncRecoverySaved')}</button>
</p>
