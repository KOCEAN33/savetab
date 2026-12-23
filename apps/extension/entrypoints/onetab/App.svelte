<script lang="ts">
  import { liveQuery } from 'dexie';
  import { emptyQuery, isActive, ListView, search, type Id, type ItemRecord, type SearchQuery } from '@savetab/core';
  import { restoredItem } from '@/lib/backup';
  import { db, syncAccount } from '@/lib/db';
  import { t } from '@/lib/i18n';
  import { touchRecent } from '@/lib/recent';
  import { route } from '@/lib/route.svelte';
  import { readSyncState } from '@/lib/sync-state';
  import { result } from '@/lib/ui.svelte';
  import IoView from '@/components/IoView.svelte';
  import ListLayer from '@/components/ListLayer.svelte';
  import ListPage from '@/components/ListPage.svelte';
  import SearchBar from '@/components/SearchBar.svelte';
  import SideNav from '@/components/SideNav.svelte';
  import SyncBar from '@/components/SyncBar.svelte';
  import SyncButton from '@/components/SyncButton.svelte';
  import TrashView from '@/components/TrashView.svelte';

  // Ceiling: the page reads every record on each change. Fine for tens of thousands of
  // tabs; switch to per-folder queries if large lists stutter.
  const records = liveQuery(() => db.items.toArray());
  const account = liveQuery(() => syncAccount());
  const sync = liveQuery(readSyncState);

  /** Shown once: the background restored the list from the backup taken at this time. */
  let restoredFrom = $state<number | null>(null);
  function showRestored(at: number | null) {
    if (at === null) return;
    restoredFrom = at;
    void restoredItem.setValue(null);
  }
  void restoredItem.getValue().then(showRestored);
  restoredItem.watch(showRestored);

  // The omnibox opens the page with ?q=<text>.
  let query = $state<SearchQuery>({ ...emptyQuery, text: new URLSearchParams(location.search).get('q') ?? '' });

  const view = $derived(new ListView(($records ?? []) as ItemRecord[]));
  const results = $derived(isActive(query) ? search(view, query) : null);
  // An item trashed from another page or device sends this page back to the root.
  const place = $derived(route.place && view.get(route.place) ? route.place : null);

  /** A search shows its results over whatever view is open, and choosing a place ends it. */
  const shown = $derived(results ? null : route.view);
  function open(to: Parameters<typeof route.go>[0]) {
    query = { ...emptyQuery };
    result.now = null;
    if (to && view.get(to)?.kind === 'folder') void touchRecent(to);
    route.go(to);
  }

  function focusSearch(folderId?: Id | null) {
    if (folderId !== undefined) query.folderId = folderId;
    document.querySelector<HTMLInputElement>('.search-input')?.focus();
  }
</script>

<div class="page">
  <header class="top">
    <button class="brand" onclick={() => open(null)}>savetab</button>
    <SearchBar bind:query {view} />
    {#if $sync}<SyncButton state={$sync} onopen={() => open('settings')} />{/if}
  </header>

  {#if $sync && shown !== 'settings'}<SyncBar state={$sync} onopen={() => open('settings')} />{/if}
  {#if restoredFrom !== null}
    <p role="alert">{t('restoredFromBackup', { date: new Date(restoredFrom).toLocaleString() })}</p>
  {/if}

  <div class="columns">
    <SideNav {view} {place} shown={results ? 'search' : shown} onopen={open} />
    <main>
      {#if shown === 'settings'}
        <!-- Loaded on demand: Argon2id comes with the sync steps, and the list must paint first. -->
        {#await import('@/components/SettingsView.svelte') then { default: SettingsView }}<SettingsView />{/await}
      {:else if shown === 'io'}
        <IoView {view} />
      {:else if shown === 'trash'}
        <TrashView {view} />
      {:else if $records}
        <ListPage {view} {place} {results} onopen={open} />
      {/if}
    </main>
  </div>
</div>
<ListLayer
  {view}
  {place}
  {results}
  listOpen={shown === null && results === null}
  server={$account?.serverUrl}
  onopen={open}
  onsearch={focusSearch}
/>
