<script lang="ts">
  import { updateItem, type Id, type ListView, type SearchResult } from '@savetab/core';
  import { copyLinks } from '@/lib/clipboard';
  import { groupsOf } from '@/lib/drop-target';
  import { t } from '@/lib/i18n';
  import { clickIntent, restoreSelected } from '@/lib/restore';
  import { selectCommand, type SelectCommand } from '@/lib/selection';
  import { act, chooser, moveBack, picked, pickedTrash, pickOnly, selectMenu, selection, trash } from '@/lib/ui.svelte';
  import Menu, { pointAnchor } from './Menu.svelte';

  let { view, place, results }: { view: ListView; place: Id | null; results: SearchResult | null } = $props();

  const items = $derived(picked(view));
  const trashed = $derived(pickedTrash(view));
  const ids = $derived(items.map((i) => i.id));
  const tabs = $derived(items.flatMap((i) => (i.kind === 'group' ? view.tabs(i.id) : i.kind === 'tab' ? [i] : [])));
  const sources = $derived(new Set(tabs.map((x) => x.parentId)).size);

  function done(fn: () => unknown) {
    void fn();
    selection.clear();
  }

  /** The rows of the clicked one's kind in the open place or the search, top to bottom. */
  function order(kind: 'tab' | 'group'): Id[] {
    if (results) return results.groups.flatMap((r) => (kind === 'group' ? [r.group.id] : r.tabs.map((x) => x.id)));
    const open = place === null ? undefined : view.get(place);
    const groups = open?.kind === 'group' ? [open.id] : groupsOf(view, open?.id ?? null).map((g) => g.id);
    return kind === 'group' ? groups : groups.flatMap((g) => view.tabs(g).map((x) => x.id));
  }

  function command(c: SelectCommand) {
    const at = selectMenu.id!;
    selectMenu.id = null;
    const all = view.trashed.map((r) => r.id);
    if (all.includes(at)) return pickOnly('trash', selectCommand(c, all, new Set(selection), at));
    const kind = view.get(at)?.kind === 'group' ? 'group' : 'tab';
    const same = items.filter((i) => i.kind === kind).map((i) => i.id);
    pickOnly(kind, selectCommand(c, order(kind), new Set(same), at));
  }

  const COMMANDS = [
    ['all', 'selectAll'],
    ['none', 'deselectAll'],
    ['invert', 'invertSelection'],
    ['allExcept', 'selectAllExcept'],
    ['thisAndAbove', 'selectThisAndAbove'],
    ['thisAndBelow', 'selectThisAndBelow'],
  ] as const satisfies [SelectCommand, string][];
</script>

{#if selectMenu.id}
  {#key [selectMenu.x, selectMenu.y].join()}
    <Menu anchor={pointAnchor(selectMenu.x, selectMenu.y)} onclose={() => (selectMenu.id = null)}>
      {#each COMMANDS as [c, label] (c)}
        <button role="menuitem" onclick={() => command(c)}>{t(label)}</button>
      {/each}
    </Menu>
  {/key}
{/if}

{#if trashed.length > 0}
  <div class="float-bar" role="toolbar" aria-label={t('selection')}>
    <span>{t('selectedCount', { n: trashed.length })}</span>
    <button class="link-button" onclick={() => moveBack(trashed.map((r) => r.id))}>{t('moveBack')}</button>
    <button class="link-button" onclick={() => selection.clear()}>{t('clear')}</button>
  </div>
{:else if items.length > 0}
  <div class="float-bar" role="toolbar" aria-label={t('selection')}>
    <span>
      {sources > 1 && items[0]!.kind === 'tab'
        ? t('selectedFrom', { n: items.length, from: sources })
        : t('selectedCount', { n: items.length })}
    </span>
    <button class="link-button" onclick={(e) => done(() => restoreSelected(tabs, clickIntent(e, view.settings), view.settings))}>
      {t('restore')}
    </button>
    <button class="link-button" onclick={() => done(() => Object.assign(chooser, { ids, mode: 'move' }))}>{t('menuMove')}</button>
    <button class="link-button" onclick={() => done(() => Object.assign(chooser, { ids, mode: 'copy' }))}>{t('menuCopy')}</button>
    <button
      class="link-button"
      onclick={() => {
        const all = ids;
        done(() =>
          act(async (tx) => {
            for (const id of all) await updateItem(tx, id, { star: true });
          }),
        );
      }}>{t('star')}</button
    >
    <button class="link-button" onclick={() => copyLinks(view, items)}>{t('copyLinks')}</button>
    <button class="link-button" onclick={() => trash(items)}>{t('moveToTrash')}</button>
    <button class="link-button" onclick={() => selection.clear()}>{t('clear')}</button>
  </div>
{/if}
