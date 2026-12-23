<script lang="ts">
  import { t } from '@/lib/i18n';

  let { hosts, onchange }: { hosts: string[]; onchange: (hosts: string[]) => void } = $props();

  let editing = $state(false);
  let typed = $state('');

  function add() {
    const host = typed.trim().toLowerCase();
    typed = '';
    if (host && !hosts.includes(host)) onchange([...hosts, host]);
  }

  const words = $derived(editing ? t('done') : t('edit'));
</script>

<div class="setting" class:editing>
  <span>{t('excludedLegend')}</span>
  <button
    class="link-button"
    aria-expanded={editing}
    aria-label={`${t('excludedLegend')}: ${words}`}
    onclick={() => (editing = !editing)}>{words}</button
  >
</div>
{#if editing}
  <div class="setting-open">
    <p class="meta">{t('excludedHint')}</p>
    <ul class="hosts">
      {#each hosts as host (host)}
        <li>
          <span>{host}</span>
          <button
            class="link-button"
            aria-label={`${host}: ${t('remove')}`}
            onclick={() => onchange(hosts.filter((h) => h !== host))}>{t('remove')}</button
          >
        </li>
      {/each}
    </ul>
    <form
      class="host-form"
      onsubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <input
        type="text"
        placeholder="www.example.com"
        aria-label={t('hostToExclude')}
        bind:value={typed}
        {@attach (el) => el.focus()}
      />
      <button class="button" type="submit">{t('add')}</button>
    </form>
  </div>
{/if}
