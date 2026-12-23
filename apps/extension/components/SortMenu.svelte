<script lang="ts">
  import { sortGroups, type Id, type SortKey } from '@savetab/core';
  import { t } from '@/lib/i18n';
  import { change, dedupe, menu, ROOT } from '@/lib/ui.svelte';
  import Menu from './Menu.svelte';

  /** The orders for the groups of a folder, or of "Unsorted", whose menu also cleans the whole list. */
  let { id, anchor }: { id: Id; anchor: HTMLElement } = $props();

  const ORDERS = [
    ['title', false, 'sortTitle'],
    ['title', true, 'sortTitleReverse'],
    ['created', false, 'sortCreated'],
    ['created', true, 'sortCreatedReverse'],
    ['modified', false, 'sortModified'],
    ['modified', true, 'sortModifiedReverse'],
    ['accessed', false, 'sortAccessed'],
    ['accessed', true, 'sortAccessedReverse'],
  ] as const satisfies [SortKey, boolean, string][];

  function sort(key: SortKey, reverse: boolean) {
    const parentId = id === ROOT ? null : id;
    menu.id = null;
    void change(
      (tx) => sortGroups(tx, parentId, key, reverse),
      () => ({ text: t('sortedGroups') }),
    );
  }
</script>

<Menu {anchor} onclose={() => (menu.id = null)}>
  <p class="menu-field meta">{t('sortGroups')}</p>
  {#each ORDERS as [key, reverse, label] (label)}
    <button role="menuitem" onclick={() => sort(key, reverse)}>{t(label)}</button>
  {/each}
  {#if id === ROOT}
    <hr />
    <button role="menuitem" onclick={() => ((menu.id = null), dedupe([null]))}>{t('removeDuplicates')}</button>
  {/if}
</Menu>
