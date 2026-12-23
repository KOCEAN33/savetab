<script lang="ts">
  import { emptyTrash, restoreFromTrash, type ItemRecord, type ListView, type Tab } from '@savetab/core';
  import { transact } from '@/lib/db';
  import { t, tn } from '@/lib/i18n';
  import { dateTime } from '@/lib/sync-text';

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

  function deleteAll() {
    if (confirm(t('confirmEmptyTrash'))) void transact((tx) => emptyTrash(tx));
  }
</script>

<section class="trash" aria-label={t('trash')}>
  <h2>{t('trash')}</h2>
  {#if trashed.length === 0}
    <p>{t('trashEmpty')}</p>
  {:else}
    <ul class="trash-list">
      {#each trashed as r (r.id)}
        {@const l = label(r)}
        <li class="trash-row">
          <span class="trash-item">
            <span class="trash-name" class:auto={l.auto}>
              <span class="trash-first">{l.name}</span>
              {#if l.more}<span class="trash-more">{l.more}</span>{/if}
            </span>
            <span class="meta">{t('trashedAt', { kind: KIND_LABEL[r.kind ?? 'tab']!, date: dateTime(r.trashedAt ?? 0) })}</span>
          </span>
          <button class="link-button" onclick={() => transact((tx) => restoreFromTrash(tx, [r.id]))}>{t('moveBack')}</button>
        </li>
      {/each}
    </ul>
    <p><button class="link-button" onclick={deleteAll}>{t('emptyTrash')}</button></p>
  {/if}
</section>
