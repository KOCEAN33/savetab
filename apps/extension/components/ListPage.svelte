<script lang="ts">
  import { tick } from 'svelte';
  import { dndzone, dragHandleZone, setKeyboardDragTrigger, TRIGGERS, type DndEvent } from 'svelte-dnd-action';
  import {
    copyItems,
    createFolder,
    importGroups,
    emptyQuery,
    type ListView,
    sortGroups,
    moveItems,
    moveToNewGroup,
    type Group,
    type Id,
    type Item,
    type SearchQuery,
    type SearchResult,
    type SortKey,
    type Tab,
  } from '@savetab/core';
  import { transact } from '@/lib/db';
  import { DROP_TARGET, FLIP_MS } from '@/lib/motion';
  import { touchRecent } from '@/lib/recent';
  import { navigate } from '@/lib/keynav';
  import { marquee } from '@/lib/row-select';
  import { linksFromData } from '@/lib/links-in';
  import { carried, carry, dedupe, dragCount, editing, keys, menu, nextStill, oneShelf, spend } from '@/lib/ui.svelte';
  import { t, tn } from '@/lib/i18n';
  import FolderRow from './FolderRow.svelte';
  import GroupView from './GroupView.svelte';
  import LocationDialog from './LocationDialog.svelte';
  import SelectionBar from './SelectionBar.svelte';
  import FolderBar from './FolderBar.svelte';
  import ItemMenu from './ItemMenu.svelte';

  // Enter stays free for opening links; Space starts a keyboard drag.
  setKeyboardDragTrigger('space');

  let {
    view,
    place,
    results,
    server,
    query = $bindable(),
    onopen,
  }: {
    view: ListView;
    /** The open folder or group, null for the root. */
    place: Id | null;
    /** The search in use, which replaces the place's content. */
    results: SearchResult | null;
    /** The sync server's URL on a device with an account. */
    server?: string;
    query: SearchQuery;
    onopen: (id: Id | null) => void;
  } = $props();

  const folder = $derived(place && view.get(place)?.kind === 'folder' ? place : null);
  let draggingTab = $state(false);
  const total = $derived(view.tabCount(null));

  /** Items per page in a folder. A long folder pages with "Next {N}" and "Previous {N}". */
  const PAGE_SIZE = 50;
  let page = $state(0);
  $effect(() => {
    void folder;
    page = 0;
  });
  const groups = $derived(view.children(folder).filter((i): i is Group => i.kind === 'group'));

  /** Groups drawn before the first paint. The rest of the page follows in later frames, so a long list shows at once. */
  const FIRST_PAINT = 8;
  let limit = $state(FIRST_PAINT);
  $effect(() => {
    if (limit < Math.min(groups.length, PAGE_SIZE)) requestAnimationFrame(() => (limit += FIRST_PAINT));
  });
  const shown = () => groups.slice(pageStart, pageStart + Math.min(limit, PAGE_SIZE));
  const pageCount = $derived(Math.max(1, Math.ceil(groups.length / PAGE_SIZE)));
  const pageStart = $derived(Math.min(page, pageCount - 1) * PAGE_SIZE);
  /** The first group after the ones drawn: a drop at the end lands before it. */
  const afterShown = $derived(groups[pageStart + Math.min(limit, PAGE_SIZE)]?.id ?? null);
  const nextCount = $derived(Math.min(PAGE_SIZE, groups.length - pageStart - PAGE_SIZE));

  let items = $derived(shown().filter((g) => !carried.has(g.id)));
  /** Groups and tabs of the open folder, top to bottom, for the tick menu's range commands. */
  const order = $derived(groups.flatMap((g) => [g.id, ...view.tabs(g.id).map((t) => t.id)]));
  const menuItem = $derived(menu.id ? view.get(menu.id) : undefined);
  let newGroupItems = $state<Tab[]>([]);

  function run<T>(fn: Parameters<typeof transact<T>>[0]): Promise<T | undefined> {
    return transact(fn).catch((err) => {
      items = shown();
      newGroupItems = [];
      alert(err instanceof Error ? err.message : String(err));
      return undefined;
    });
  }

  async function open(item: Item | null) {
    if (item === null || item.kind === 'folder') {
      onopen(item?.id ?? null);
      if (item) void touchRecent(item.id);
      return;
    }
    const group = item.kind === 'tab' && item.parentId ? view.get(item.parentId) : item;
    onopen(group?.parentId ?? null);
    await tick();
    document.querySelector(`[data-id="${item.id}"]`)?.scrollIntoView({ block: 'start' });
  }

  let mainEl = $state<HTMLElement>();

  function onListKey(e: KeyboardEvent) {
    if (!mainEl?.contains(e.target as Node)) return;
    const parent = folder ? (view.get(folder)?.parentId ?? null) : undefined;
    if (navigate(e, mainEl!, () => parent !== undefined && open(parent === null ? null : view.get(parent)!))) {
      e.preventDefault();
    }
  }

  /** `/` focuses search. Alt+/ also restricts it to the open folder. Keys typed into a field are left alone. */
  function onWindowKey(e: KeyboardEvent) {
    onListKey(e);
    const t = e.target as HTMLElement;
    if (e.code !== 'Slash' || e.ctrlKey || e.metaKey || t.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    if (e.altKey) query.folderId = folder;
    document.querySelector<HTMLInputElement>('.search-input')?.focus();
  }

  async function newFolder() {
    const id = await run((tx) => createFolder(tx, folder, ''));
    if (id) editing.title = id;
  }

  function considerItems(e: CustomEvent<DndEvent<Group>>) {
    if (e.detail.info.trigger === TRIGGERS.DRAG_STARTED) carry(view, e.detail.info.id);
    items = e.detail.items.filter((g) => !carried.has(g.id));
  }

  function finalizeItems(e: CustomEvent<DndEvent<Group>>) {
    carried.clear();
    items = e.detail.items;
    const { id, trigger } = e.detail.info;
    const copy = keys.copy;
    // A copy leaves the source in place, which the list's own data never stopped showing.
    if (copy || trigger !== TRIGGERS.DROPPED_INTO_ZONE) items = shown();
    if (trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    const at = e.detail.items.findIndex((g) => g.id === id);
    if (at === -1) return;
    const moving = spend(view, id);
    if (!oneShelf(moving)) return void (items = shown());
    const ids = moving.map((i) => i.id);
    const before = nextStill(e.detail.items, at, ids) ?? afterShown;
    void run(async (tx) => {
      if (copy) await copyItems(tx, ids, folder, before);
      else await moveItems(tx, ids, folder, before);
    });
  }

  const LINK_TYPES = ['text/uri-list', 'text/html', 'text/plain'];

  /** Links dropped from outside the page become a new group at the top of the open folder. */
  function dropLinks(e: DragEvent) {
    const data = e.dataTransfer;
    if (!data || !LINK_TYPES.some((type) => data.types.includes(type))) return;
    e.preventDefault();
    const links = linksFromData(data).map((l) => ({ ...l, favIconUrl: '' }));
    const parent = folder;
    if (links.length > 0) void run((tx) => importGroups(tx, [links], parent));
  }

  function finalizeNewGroup(e: CustomEvent<DndEvent<Tab>>) {
    draggingTab = false;
    const { id, trigger } = e.detail.info;
    newGroupItems = [];
    if (trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
    const moving = spend(view, id);
    if (!oneShelf(moving)) return;
    const ids = moving.map((i) => i.id);
    void run((tx) => moveToNewGroup(tx, ids, folder));
  }
</script>

<!-- The drop finishes after the drop animation, by which time the key may be up, so the
     modifier state comes from the last pointer event, which is the release itself. -->
<svelte:window
  onkeydown={onWindowKey}
  onmousemovecapture={(e) => (keys.copy = e.ctrlKey || e.altKey)}
  onmouseupcapture={(e) => (keys.copy = e.ctrlKey || e.altKey)}
/>

<!-- svelte-dnd-action drags with pointer events, so a native drop here always comes from outside. -->
<div
  class="list-page"
  role="presentation"
  bind:this={mainEl}
  use:marquee
  ondragover={(e) => {
    if (e.dataTransfer && LINK_TYPES.some((type) => e.dataTransfer!.types.includes(type))) e.preventDefault();
  }}
  ondrop={dropLinks}
>
  {#if results}
    <SelectionBar {view} order={results.groups.flatMap((r) => [r.group.id, ...r.tabs.map((t) => t.id)])} />
    {#each results.folders as f (f.id)}
      <FolderRow folder={f} {view} onopen={() => ((query = { ...emptyQuery }), open(f))} />
    {/each}
    {#each results.groups as r (r.group.id)}
      <GroupView group={r.group} {view} shown={r.tabs} ondragging={() => {}} />
    {/each}
  {:else}
    <div class="list-head">
      <FolderBar {view} current={folder} onopen={open} onnew={newFolder} />
      <div class="list-tools">
        <h1 class="page-total meta">{tn('pageTotal', total)}</h1>
        <button class="link-button" onclick={() => dedupe([folder])}>{t('removeDuplicates')}</button>
        <select
          aria-label={t('sortGroups')}
          value=""
          onchange={(e) => {
            const [key, dir] = e.currentTarget.value.split(':') as [SortKey, string];
            e.currentTarget.value = '';
            void run((tx) => sortGroups(tx, folder, key, dir === 'reverse'));
          }}
        >
          <option value="" disabled>{t('sortGroups')}</option>
          <option value="title:">{t('sortTitle')}</option>
          <option value="title:reverse">{t('sortTitleReverse')}</option>
          <option value="created:">{t('sortCreated')}</option>
          <option value="created:reverse">{t('sortCreatedReverse')}</option>
          <option value="modified:">{t('sortModified')}</option>
          <option value="modified:reverse">{t('sortModifiedReverse')}</option>
          <option value="accessed:">{t('sortAccessed')}</option>
          <option value="accessed:reverse">{t('sortAccessedReverse')}</option>
        </select>
      </div>
    </div>

    <SelectionBar {view} {order} />

    {#if groups.length === 0}
      <p class="empty meta">
        {folder ? t('emptyFolder') : t('emptyList')}
      </p>
    {/if}

    <div
      class="groups"
      use:dragHandleZone={{ items, type: 'group', flipDurationMs: FLIP_MS, transformDraggedElement: dragCount(view), useCursorForDetection: true, zoneTabIndex: -1, zoneItemTabIndex: -1, ...DROP_TARGET }}
      onconsider={considerItems}
      onfinalize={finalizeItems}
    >
      {#each items as item (item.id)}
        <GroupView group={item} {view} ondragging={(on) => (draggingTab = on)} />
      {/each}
    </div>

    {#if pageCount > 1}
      <nav class="pager" aria-label={t('pages')}>
        {#if pageStart > 0}
          <button class="link-button" onclick={() => (page = pageStart / PAGE_SIZE - 1)}>{t('previousPage', { n: PAGE_SIZE })}</button>
        {/if}
        <span class="meta">{t('pageRange', { from: pageStart + 1, to: Math.min(pageStart + PAGE_SIZE, groups.length), total: groups.length })}</span>
        {#if nextCount > 0}
          <button class="link-button" onclick={() => (page = pageStart / PAGE_SIZE + 1)}>{t('nextPage', { n: nextCount })}</button>
        {/if}
      </nav>
    {/if}

    <div class="drop-new-group" class:hidden={!draggingTab}>
      {#if draggingTab}<p class="meta">{t('dropNewGroup')}</p>{/if}
      <ul
        class="tabs"
        use:dndzone={{ items: newGroupItems, type: 'tab', flipDurationMs: FLIP_MS, ...DROP_TARGET }}
        onconsider={(e) => (newGroupItems = e.detail.items)}
        onfinalize={finalizeNewGroup}
      >
        {#each newGroupItems as t (t.id)}<li class="tab">{t.title}</li>{/each}
      </ul>
    </div>
  {/if}
</div>

{#if menuItem}
  {#key menuItem.id}<ItemMenu item={menuItem} {view} server={server} />{/key}
{/if}
<LocationDialog {view} />
