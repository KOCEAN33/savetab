<script lang="ts">
  import type { Id, ListView, SearchQuery } from '@savetab/core';
  import { t } from '@/lib/i18n';

  let { query = $bindable(), view }: { query: SearchQuery; view: ListView } = $props();

  let showFilters = $state(false);
  let el = $state<HTMLElement>();

  /** Conditions in use, beside the text itself. */
  const inUse = $derived(
    [query.caseSensitive, query.wholeWords, query.starred, query.hasNotes, query.namedOnly].filter(Boolean).length +
      [query.createdFrom, query.createdTo, query.folderId].filter((v) => v !== null).length,
  );

  /** Every folder with its path, for the "restrict to a folder" filter. */
  const folders = $derived.by(() => {
    const out: { id: Id; path: string }[] = [];
    const walk = (parentId: Id | null, prefix: string) => {
      for (const item of view.children(parentId)) {
        if (item.kind !== 'folder') continue;
        const path = `${prefix}${item.title || t('untitledFolder')}`;
        out.push({ id: item.id, path });
        walk(item.id, `${path} / `);
      }
    };
    walk(null, '');
    return out;
  });

  const day = (ms: number | null) => (ms === null ? '' : new Date(ms).toLocaleDateString('sv'));
  /** Local midnight, or the last ms of the day for an upper bound. */
  function toMs(value: string, endOfDay: boolean): number | null {
    if (!value) return null;
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y!, m! - 1, d! + (endOfDay ? 1 : 0)).getTime() - (endOfDay ? 1 : 0);
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (!el?.contains(e.target as Node)) showFilters = false;
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') showFilters = false;
  }}
/>

<div class="search" role="search" bind:this={el}>
  <input class="search-input" type="search" aria-label={t('search')} placeholder={t('search')} bind:value={query.text} />
  <button class="search-conditions" aria-expanded={showFilters} onclick={() => (showFilters = !showFilters)}
    >{inUse > 0 ? t('searchConditionsOn', { n: inUse }) : t('searchConditions')}</button
  >
  {#if showFilters}
    <div class="search-filters" role="group" aria-label={t('searchConditions')}>
      <label><input type="checkbox" bind:checked={query.caseSensitive} /> {t('caseSensitive')}</label>
      <label><input type="checkbox" bind:checked={query.wholeWords} /> {t('wholeWords')}</label>
      <label><input type="checkbox" bind:checked={query.starred} /> {t('starred')}</label>
      <label><input type="checkbox" bind:checked={query.hasNotes} /> {t('hasNotes')}</label>
      <label><input type="checkbox" bind:checked={query.namedOnly} /> {t('namedOnly')}</label>
      <label>
        {t('createdFrom')}
        <input type="date" value={day(query.createdFrom)} onchange={(e) => (query.createdFrom = toMs(e.currentTarget.value, false))} />
      </label>
      <label>
        {t('createdTo')}
        <input type="date" value={day(query.createdTo)} onchange={(e) => (query.createdTo = toMs(e.currentTarget.value, true))} />
      </label>
      <label>
        {t('inFolder')}
        <select bind:value={query.folderId}>
          <option value={null}>{t('everywhere')}</option>
          {#each folders as f (f.id)}<option value={f.id}>{f.path}</option>{/each}
        </select>
      </label>
    </div>
  {/if}
</div>
