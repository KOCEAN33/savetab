<script lang="ts">
  import {
    makeGroup,
    mergeInnerGroups,
    TOP,
    updateItem,
    type Group,
    type Id,
    type Item,
    type ItemPatch,
    type ListView,
    type RestoreTarget,
    type TabGroupColor,
  } from '@savetab/core';
  import { browser } from 'wxt/browser';
  import { copyLinks } from '@/lib/clipboard';
  import { clickIntent, restoreGroup, restoreSelected } from '@/lib/restore';
  import { isHeld } from '@/lib/drop-target';
  import { saveHtml } from '@/lib/save-html';
  import { activeShare, shareItem, shareLink, stopSharing } from '@/lib/share';
  import { act, change, chooser, dedupe, editing, menu, placeAt, selection, targets, trash } from '@/lib/ui.svelte';
  import { t } from '@/lib/i18n';
  import Menu from './Menu.svelte';

  /** `server` is the sync server's URL on a device with an account. Sharing needs one. */
  let {
    item,
    view,
    anchor,
    server,
    onopen,
  }: { item: Item; view: ListView; anchor: HTMLElement; server?: string; onopen: (id: Id) => void } = $props();

  // The page keys this component by item, and a mutation may run after the menu closed and unmounted.
  // svelte-ignore state_referenced_locally
  const id = item.id;

  /** The items the entries apply to. Entries that only make sense on one item hide when there are more. */
  const items = $derived(targets(view, id));
  const many = $derived(items.length > 1);
  const shared = $derived(activeShare(item));

  /** The upload and the delete can fail on the network, which `act` does not cover. */
  function sharing(fn: () => Promise<unknown>) {
    close(() => fn().catch(() => alert(t('shareFailed'))));
  }

  function share() {
    const shownView = view;
    const shownItem = item;
    sharing(async () => {
      const url = await shareItem(shownView, shownItem);
      // The page can lose focus during the upload, and the clipboard then refuses the write.
      await navigator.clipboard.writeText(url).catch(() => alert(t('shareNotCopied')));
    });
  }

  /**
   * `fn` gets the items and runs first: closing unmounts this component, and `item` is gone after
   * that. An entry applied to the picked items spends the selection.
   */
  function close(fn: (all: Item[]) => unknown) {
    const all = items;
    void fn(all);
    menu.id = null;
    if (all.length > 1) selection.clear();
  }

  const choose = (mode: 'move' | 'copy') => close((all) => Object.assign(chooser, { ids: all.map((i) => i.id), mode }));

  const groupsIn = (all: Item[]) => all.filter((i): i is Group => i.kind === 'group');

  /** Patch the items whose kind is in `kinds`, the kinds the entry is shown for. */
  const set = (patch: ItemPatch, kinds: Item['kind'][]) =>
    close((all) =>
      act(async (tx) => {
        for (const i of all) if (kinds.includes(i.kind)) await updateItem(tx, i.id, patch);
      }),
    );

  function setOpenAs(all: Item[], change: Partial<Group['openAs']>) {
    return act(async (tx) => {
      for (const g of groupsIn(all)) await updateItem(tx, g.id, { openAs: { ...g.openAs, ...change } });
    });
  }

  function createGroup() {
    close(async () => {
      const made = await act((tx) => makeGroup(tx, id));
      if (!made) return;
      onopen(made);
      editing.title = made;
    });
  }

  function mergeGroups() {
    close(() => change((tx) => mergeInnerGroups(tx, id), () => ({ text: t('mergedGroups') })));
  }

  /** Folders have one level, so a copy of one has nowhere else to go than beside it. */
  function copyFolder() {
    close(() => placeAt(view, [id], { parentId: null, before: TOP }, true));
  }

  /** A restore choice sticks to the group: Restore all and a title click use it until "Use default restore". */
  function restoreIn(e: MouseEvent, restoreTarget: RestoreTarget) {
    const intent = clickIntent(e, view.settings);
    const settings = view.settings;
    close(async (all) => {
      const groups = groupsIn(all).map((g) => ({ group: g, tabs: view.tabs(g.id) }));
      await act(async (tx) => {
        for (const { group } of groups) await updateItem(tx, group.id, { restoreTarget });
      });
      for (const { group, tabs } of groups) await restoreGroup(tabs, intent, settings, { ...group, restoreTarget });
    });
  }

  /** Browsers without the tab group API, such as Firefox before 139, hide the tab group entries. */
  const hasTabGroups = !!browser.tabGroups;
  const COLORS = [
    ['grey', 'colorGrey'],
    ['blue', 'colorBlue'],
    ['red', 'colorRed'],
    ['yellow', 'colorYellow'],
    ['green', 'colorGreen'],
    ['pink', 'colorPink'],
    ['purple', 'colorPurple'],
    ['cyan', 'colorCyan'],
    ['orange', 'colorOrange'],
  ] as const satisfies [TabGroupColor, string][];
</script>

{#snippet star()}
  <button role="menuitem" onclick={() => set({ star: !item.star }, ['tab', 'group'])}>
    {item.star ? t('menuRemoveStar') : many ? t('star') : item.kind === 'group' ? t('menuStarGroup') : t('menuStarTab')}
  </button>
{/snippet}

{#snippet pin(pinned: boolean)}
  <button role="menuitem" onclick={() => set({ pinnedTop: !pinned }, ['group', 'folder'])}>{pinned ? t('menuUnpin') : t('menuPinTop')}</button>
{/snippet}

<Menu {anchor} onclose={() => (menu.id = null)}>
  {#if many}
    <p class="menu-field meta">{t('selectedCount', { n: items.length })}</p>
  {:else}
    <button role="menuitem" onclick={() => close(() => (editing.title = id))}>{t('menuRename')}</button>
    <button role="menuitem" onclick={() => close(() => (editing.notes = id))}>
      {view.notes(item) ? t('menuEditNote') : t('menuAddNote')}
    </button>
  {/if}
  {#if item.kind === 'folder'}
    {@render pin(item.pinnedTop)}
    <hr />
    <button role="menuitem" onclick={createGroup}>{t('menuCreateGroupWithin')}</button>
    <button role="menuitem" onclick={mergeGroups}>{t('menuMergeInnerGroups')}</button>
    <hr />
    <button role="menuitem" onclick={copyFolder}>{t('menuCopyFolder')}</button>
  {:else if item.kind === 'group'}
    {@const openAs = item.openAs}
    {@render star()}
    <button role="menuitem" onclick={() => set({ locked: !item.locked }, ['group'])}>
      {item.locked ? t('menuUnlockGroup') : t('menuLockGroup')}
    </button>
    {@render pin(item.pinnedTop)}
    <hr />
    <button role="menuitem" onclick={(e) => restoreIn(e, 'current')}>{t('menuRestoreCurrent')}</button>
    <button role="menuitem" onclick={(e) => restoreIn(e, 'new')}>{t('menuRestoreNew')}</button>
    <button role="menuitem" onclick={(e) => restoreIn(e, 'incognito')}>{t('menuRestoreIncognito')}</button>
    {#if item.restoreTarget !== 'default'}
      <button role="menuitem" onclick={() => set({ restoreTarget: 'default' }, ['group'])}>{t('menuUseDefaultRestore')}</button>
    {/if}
    {#if hasTabGroups}
      <button
        role="menuitemcheckbox"
        aria-checked={openAs.mode === 'tabGroup'}
        onclick={() => close((all) => setOpenAs(all, { mode: openAs.mode === 'tabGroup' ? 'window' : 'tabGroup' }))}
      >
        {t('menuOpenAsTabGroup')}
      </button>
      {#if openAs.mode === 'tabGroup'}
        <label class="menu-field">
          {t('tabGroupColor')}
          <select
            value={openAs.color}
            onchange={(e) => {
              const color = e.currentTarget.value as TabGroupColor;
              void setOpenAs(items, { color });
            }}
          >
            {#each COLORS as [c, key] (c)}<option value={c}>{t(key)}</option>{/each}
          </select>
        </label>
        <button
          role="menuitemcheckbox"
          aria-checked={openAs.collapsed}
          onclick={() => close((all) => setOpenAs(all, { collapsed: !openAs.collapsed }))}
        >
          {t('tabGroupCollapsed')}
        </button>
      {/if}
    {/if}
    <hr />
  {:else}
    {@render star()}
    <hr />
    <button
      role="menuitem"
      onclick={(e) => {
        const intent = { ...clickIntent(e, view.settings), newWindow: true };
        const settings = view.settings;
        close((all) => restoreSelected(all.filter((i) => i.kind === 'tab'), intent, settings));
      }}
    >
      {t('menuOpenNewWindow')}
    </button>
    <button role="menuitemcheckbox" aria-checked={item.pinOnOpen} onclick={() => set({ pinOnOpen: !item.pinOnOpen }, ['tab'])}>
      {t('menuPinOnOpen')}
    </button>
    <hr />
  {/if}
  {#if item.kind !== 'folder'}
    {#if !isHeld(view, item)}<button role="menuitem" onclick={() => choose('move')}>{t('menuMove')}</button>{/if}
    <button role="menuitem" onclick={() => choose('copy')}>{t('menuCopy')}</button>
  {/if}
  {#if item.kind !== 'tab'}
    <button role="menuitem" onclick={() => close((all) => dedupe(all.map((i) => i.id)))}>{t('menuDedupeWithin')}</button>
  {/if}
  <button role="menuitem" onclick={() => close((all) => copyLinks(view, all))}>
    {item.kind === 'tab' && !many ? t('menuCopyLink') : t('menuCopyLinks')}
  </button>
  {#if item.kind !== 'tab' && !many}
    <button role="menuitem" onclick={() => close(() => saveHtml(view, item))}>{t('menuSaveHtml')}</button>
    {#if server && shared}
      <button role="menuitem" onclick={() => close(() => navigator.clipboard.writeText(shareLink(server, shared)))}>
        {t('menuCopyShareLink')}
      </button>
      <button role="menuitem" onclick={() => sharing(() => stopSharing(item))}>{t('menuStopSharing')}</button>
    {:else if server}
      <button role="menuitem" onclick={share}>{t('menuShare')}</button>
    {/if}
  {/if}
  {#if !isHeld(view, item)}
    <button role="menuitem" onclick={() => close((all) => trash(all))}>{t('moveToTrash')}</button>
  {/if}
</Menu>
