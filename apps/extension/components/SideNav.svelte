<script lang="ts">
  import { createFolder, makeGroup, updateItem, type Folder, type Group, type Id, type ListView } from '@savetab/core';
  import { groupsOf } from '@/lib/drop-target';
  import { t } from '@/lib/i18n';
  import { allFolders, folderName, groupLabel, groupName } from '@/lib/names';
  import type { View } from '@/lib/route.svelte';
  import { act, editing, menu, ROOT, toggleMenu } from '@/lib/ui.svelte';
  import Icon from './Icon.svelte';

  let {
    view,
    place,
    shown,
    onopen,
  }: {
    view: ListView;
    /** The open folder or group, null for "Unsorted". */
    place: Id | null;
    /** The screen beside the tree, or null for the list at `place`. */
    shown: View | 'search' | null;
    onopen: (to: View | Id | null) => void;
  } = $props();

  const folders = $derived(allFolders(view));

  /** The groups of a folder, with the open one even while it is empty and unnamed, which hides it elsewhere. */
  function groups(parentId: Id | null): Group[] {
    const open = place === null ? undefined : view.get(place);
    const all = groupsOf(view, parentId) as Group[];
    return open?.kind === 'group' && open.parentId === parentId && !all.includes(open) ? [...all, open] : all;
  }

  /** Links right in a place. A folder kept inside another counts its own. */
  const count = (parentId: Id | null) => groups(parentId).reduce((n, g) => n + view.tabs(g.id).length, 0);

  async function make(fn: Parameters<typeof act<Id>>[0]) {
    const id = await act(fn);
    if (!id) return;
    onopen(id);
    editing.title = id;
  }

  const fold = (f: Folder) => act((tx) => updateItem(tx, f.id, { collapsed: !f.collapsed }));
</script>

{#snippet name(to: View | Id | null, kind: string, text: string, current: boolean, weak = false, parts: ReturnType<typeof groupLabel> = null)}
  <button
    class="tree-name"
    class:weak
    data-nav={kind}
    data-id={kind === 'folder' || kind === 'tree-group' ? to : undefined}
    title={text}
    aria-current={current ? 'page' : undefined}
    onclick={() => onopen(to)}
    >{#if parts}<span class="tree-first">{parts.title}</span><span class="tree-more-links">{parts.more}</span>{:else}{text}{/if}</button
  >
{/snippet}

{#snippet screen(to: View, text: string, n?: number)}
  <div class="tree-row">
    {@render name(to, 'screen', text, shown === to)}
    {#if n !== undefined}<span class="meta">{n}</span>{/if}
  </div>
{/snippet}

<nav class="tree" aria-label={t('navLabel')}>
  <div class="tree-row" data-tree="">
    {@render name(null, 'unsorted', t('unsorted'), shown === null && place === null)}
    <span class="meta">{count(null)}</span>
    <button
      class="icon-button tree-more"
      title={t('menuMore')}
      aria-label={t('moreActionsFor', { name: t('unsorted') })}
      aria-haspopup="menu"
      aria-expanded={menu.id === ROOT}
      onclick={(e) => toggleMenu(ROOT, e.currentTarget, true)}><Icon name="more" /></button
    >
  </div>
  <hr />
  {#each folders as f (f.id)}
    <div class="tree-row tree-folder" data-tree={f.id} data-drag={f.id}>
      <button
        class="icon-button fold"
        class:folded={f.collapsed}
        aria-label={t(f.collapsed ? 'expand' : 'collapse')}
        aria-expanded={!f.collapsed}
        onclick={() => fold(f)}><Icon name="chevron" /></button
      >
      {@render name(f.id, 'folder', folderName(view, f), shown === null && place === f.id)}
      <span class="meta">{count(f.id)}</span>
    </div>
    {#if !f.collapsed}
      {#each groups(f.id) as g (g.id)}
        <div class="tree-row tree-inner" data-tree={g.id} data-drag={g.id}>
          {@render name(g.id, 'tree-group', groupName(view, g), shown === null && place === g.id, !g.title, groupLabel(view, g))}
          <span class="meta">{view.tabs(g.id).length}</span>
        </div>
      {/each}
      <div class="tree-row tree-inner" data-new-in={f.id}>
        <button class="tree-name weak" data-nav="new-group" onclick={() => make((tx) => makeGroup(tx, f.id))}>+ {t('newGroup')}</button>
      </div>
    {/if}
  {/each}
  <div class="tree-row">
    <button class="tree-name weak" data-nav="new-folder" onclick={() => make((tx) => createFolder(tx, null, '', null))}>+ {t('newFolder')}</button>
  </div>
  <hr />
  {@render screen('trash', t('trash'), view.trashed.length)}
  {@render screen('io', t('importExport'))}
  {@render screen('settings', t('options'))}
</nav>
