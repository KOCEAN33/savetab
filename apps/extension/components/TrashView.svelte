<script lang="ts">
  import { onDestroy } from 'svelte';
  import { emptyTrash, type ItemRecord, type ListView, type Tab } from '@savetab/core';
  import { transact } from '@/lib/db';
  import { t, tn } from '@/lib/i18n';
  import { clickSelect, marquee, toggle } from '@/lib/row-select';
  import { dateTime } from '@/lib/sync-text';
  import { moveBack, pickedTrash, pickOnly, selection } from '@/lib/ui.svelte';
  import RowIcon from './RowIcon.svelte';

  let { view }: { view: ListView } = $props();

  const trashed = $derived(view.trashed);

  const KIND_LABEL: Record<string, string> = { folder: t('kindFolder'), group: t('kindGroup'), tab: t('kindTab') };

  const tabName = (tab: Tab) => view.title(tab) || tab.url;

  /** `auto` marks a label the user did not write, and `more` follows it without being cut off. */
  function label(r: ItemRecord): { name: string; more?: string; auto?: boolean } {
    if (r.kind === 'folder') return r.title ? { name: r.title } : { name: t('untitledFolder'), auto: true };
    if (r.kind !== 'group') return { name: tabName(r as Tab) };
    if (r.title) return { name: r.title };
    const [first, ...rest] = view.trashedTabs(r.id);
    if (!first) return { name: tn('tabCount', 0), auto: true };
    return { name: tabName(first), more: rest.length > 0 ? t('andMore', { n: rest.length }) : undefined, auto: true };
  }

  const picture = (r: ItemRecord) =>
    r.kind === 'folder' ? { icon: 'folder' as const } : r.kind === 'group' ? { icon: 'group' as const } : { tab: r as Tab };

  function deleteAll() {
    if (!confirm(t('confirmEmptyTrash'))) return;
    selection.clear();
    void transact((tx) => emptyTrash(tx));
  }

  // A row picked on another screen means nothing here, and one picked here nothing there.
  selection.clear();
  onDestroy(() => selection.clear());
</script>

<section class="trash list-page" aria-label={t('trash')} use:marquee={'trash'}>
  <div class="folder-head">
    <h2>{t('trash')}</h2>
    {#if trashed.length > 0}
      <span class="meta">{trashed.length}</span>
      <button class="link-button" onclick={() => pickOnly('trash', trashed.map((r) => r.id))}>{t('selectAll')}</button>
      <button class="link-button" onclick={deleteAll}>{t('emptyTrash')}</button>
    {/if}
  </div>
  {#if trashed.length === 0}
    <p>{t('trashEmpty')}</p>
  {:else}
    <div class="group">
      <ul class="tabs">
        {#each trashed as r (r.id)}
          {@const l = label(r)}
          <li class="tab" tabindex="-1" data-nav="trash" data-id={r.id} data-selected={selection.has(r.id) || undefined} aria-label={l.name}>
            <RowIcon id={r.id} kind="trash" name={l.name} {...picture(r)} />
            <button class="trash-name" class:weak={l.auto} tabindex="-1" onclick={(e) => clickSelect(e, 'trash', r.id) || toggle('trash', r.id)}>
              <span class="trash-first">{l.name}</span>
              {#if l.more}<span class="trash-more">{l.more}</span>{/if}
            </button>
            <span class="tab-end">
              <span class="tab-url meta">{t('trashedAt', { kind: KIND_LABEL[r.kind ?? 'tab']!, date: dateTime(r.trashedAt ?? 0) })}</span>
              <span class="tab-actions">
                <button class="link-button" onclick={() => moveBack(selection.has(r.id) ? pickedTrash(view).map((p) => p.id) : [r.id])}
                  >{t('moveBack')}</button
                >
              </span>
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</section>
