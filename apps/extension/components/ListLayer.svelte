<script lang="ts">
  import { untrack } from 'svelte';
  import type { Id, ListView, SearchResult } from '@savetab/core';
  import { drag, press, type DragHost } from '@/lib/drag.svelte';
  import { t, tn } from '@/lib/i18n';
  import { isHeld } from '@/lib/drop-target';
  import { navigate } from '@/lib/keynav';
  import { countOf, itemName, spotText } from '@/lib/names';
  import { editing, menu, result, ROOT, selectMenu, selection, undoLast } from '@/lib/ui.svelte';
  import ItemMenu from './ItemMenu.svelte';
  import LocationDialog from './LocationDialog.svelte';
  import SelectionBar from './SelectionBar.svelte';
  import SortMenu from './SortMenu.svelte';

  /** What works over the tree and the list together: the drag, the keys, and everything that floats. */
  let {
    view,
    place,
    results,
    listOpen,
    server,
    onopen,
    onsearch,
  }: {
    view: ListView;
    place: Id | null;
    results: SearchResult | null;
    /** The list of `place` is on screen, not a search or another screen. */
    listOpen: boolean;
    /** The sync server's URL on a device with an account. */
    server?: string;
    onopen: (id: Id | null) => void;
    /** Go to the search field, limited to a folder when one is given. */
    onsearch: (folderId?: Id | null) => void;
  } = $props();

  const host: DragHost = {
    get view() {
      return view;
    },
    get place() {
      return place;
    },
    get listOpen() {
      return listOpen;
    },
    onopen: (id) => onopen(id),
  };

  $effect(() => {
    void [view, place, listOpen];
    untrack(drag.refresh);
  });

  const now = $derived(drag.now);
  const kind = $derived(now?.items[0]?.kind ?? 'tab');
  const sources = $derived(new Set(now?.items.map((i) => i.parentId)).size);
  const carried = $derived.by(() => {
    if (!now) return '';
    if (now.items.length === 1) return itemName(view, now.items[0]!);
    const what = countOf(kind, now.items.length);
    return kind === 'tab' && sources > 1 ? t('dragFrom', { what, n: sources }) : what;
  });
  const staying = $derived(now && !now.copy ? now.items.filter((i) => isHeld(view, i)).length : 0);
  const action = $derived(now ? spotText(view, now.spot, kind, now.copy) : '');

  let label = $state<HTMLElement>();
  const at = $derived({
    left: Math.min((now?.x ?? 0) + 14, innerWidth - (label?.offsetWidth ?? 0) - 4),
    top: Math.min((now?.y ?? 0) + 20, innerHeight - (label?.offsetHeight ?? 0) - 4),
  });

  const menuItem = $derived(menu.id ? view.get(menu.id) : undefined);

  function nameIt(id: Id) {
    result.now = null;
    if (!document.querySelector(`[data-group="${CSS.escape(id)}"]`)) onopen(id);
    editing.title = id;
  }

  /** `/` focuses search, and Alt+/ also restricts it to the open folder. Keys typed into a field are left alone. */
  function onkeydown(e: KeyboardEvent) {
    const typing = (e.target as HTMLElement).closest('input:not([type="checkbox"]), textarea, select, dialog');
    if (e.key === 'Escape' && !typing && !menu.id && !selectMenu.id && selection.size > 0) return selection.clear();
    const parent = place === null ? null : (view.get(place)?.parentId ?? null);
    if (navigate(e, view, () => place !== null && onopen(parent))) return e.preventDefault();
    if (e.code === 'Slash' && !typing && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const open = place === null ? undefined : view.get(place);
      onsearch(e.altKey ? (open?.kind === 'folder' ? open.id : (open?.parentId ?? null)) : undefined);
    }
  }</script>

<svelte:window onpointerdown={(e) => press(e, host)} {onkeydown} />

{#if menu.id && menu.anchor && menu.sort}
  {#key menu.id}<SortMenu id={menu.id === ROOT ? ROOT : menu.id} anchor={menu.anchor} />{/key}
{:else if menuItem && menu.anchor}
  {#key menuItem.id}<ItemMenu item={menuItem} anchor={menu.anchor} {view} {server} {onopen} />{/key}
{/if}
<LocationDialog {view} />

<SelectionBar {view} {place} {results} />
{#if result.now && selection.size === 0}
  <div class="float-bar" role="status">
    <span>{result.now.text}</span>
    {#if result.now.unnamed}
      {@const id = result.now.unnamed}
      <button class="link-button" onclick={() => nameIt(id)}>{t('nameGroup')}</button>
    {/if}
    {#if result.now.undo}<button class="link-button" onclick={undoLast}>{t('undo')}</button>{/if}
  </div>
{/if}

{#if now}
  <div class="drag-label" bind:this={label} style:left="{at.left}px" style:top="{at.top}px">
    <b>{carried}</b>
    <span>{action}{staying > 0 ? `. ${tn('dropLeaves', staying)}` : ''}</span>
  </div>
{/if}
