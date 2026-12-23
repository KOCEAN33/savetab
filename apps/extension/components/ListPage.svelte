<script lang="ts">
  import { importGroups, storeIntoGroup, type Group, type Id, type ListView, type SearchResult } from '@savetab/core';
  import { groupsOf } from '@/lib/drop-target';
  import { t, tn } from '@/lib/i18n';
  import { linksFromData } from '@/lib/links-in';
  import { countOf } from '@/lib/names';
  import { marquee } from '@/lib/row-select';
  import { change } from '@/lib/ui.svelte';
  import FolderHead from './FolderHead.svelte';
  import FolderRow from './FolderRow.svelte';
  import GroupView from './GroupView.svelte';

  let {
    view,
    place,
    results,
    onopen,
  }: {
    view: ListView;
    /** The open folder or group, null for "Unsorted". */
    place: Id | null;
    /** The search in use, which replaces the place's content. */
    results: SearchResult | null;
    onopen: (id: Id | null) => void;
  } = $props();

  const open = $derived(place === null ? undefined : view.get(place));
  const folder = $derived(open?.kind === 'folder' ? open : null);
  /** A group opened on its own. Its page has no space for a new group. */
  const alone = $derived(open?.kind === 'group' ? open : null);

  /** Groups per page of a folder. A long folder pages with "Next {N}" and "Previous {N}". */
  const PAGE_SIZE = 50;
  let page = $state(0);
  $effect(() => {
    void place;
    page = 0;
  });
  const groups = $derived(alone ? [alone] : (groupsOf(view, folder?.id ?? null) as Group[]));

  /** Groups drawn before the first paint. The rest of the page follows in later frames, so a long list shows at once. */
  const FIRST_PAINT = 8;
  let limit = $state(FIRST_PAINT);
  $effect(() => {
    if (limit < Math.min(groups.length, PAGE_SIZE)) requestAnimationFrame(() => (limit += FIRST_PAINT));
  });
  const pageCount = $derived(Math.max(1, Math.ceil(groups.length / PAGE_SIZE)));
  const pageStart = $derived(Math.min(page, pageCount - 1) * PAGE_SIZE);
  const pageEnd = $derived(pageStart + Math.min(limit, PAGE_SIZE));
  const nextCount = $derived(Math.min(PAGE_SIZE, groups.length - pageStart - PAGE_SIZE));

  const LINK_TYPES = ['text/uri-list', 'text/html', 'text/plain'];
  /** A field takes a drop as text. */
  const holdsLinks = (e: DragEvent) =>
    LINK_TYPES.some((type) => e.dataTransfer?.types.includes(type)) && !(e.target as Element).closest('input, textarea');

  /** Links dropped from another page become a new group at the top of the open place, or join the open group. */
  function dropLinks(e: DragEvent) {
    if (!e.dataTransfer || !holdsLinks(e)) return;
    e.preventDefault();
    const links = linksFromData(e.dataTransfer).map((l) => ({ ...l, favIconUrl: '' }));
    if (links.length === 0) return;
    const [into, parentId, settings] = [alone?.id, folder?.id ?? null, view.settings];
    void change(
      async (tx) => {
        if (into) await storeIntoGroup(tx, into, links, settings);
        else return (await importGroups(tx, [links], parentId))[0];
      },
      (made) => ({ text: t('addedLinks', { what: countOf('tab', links.length) }), unnamed: made }),
    );
  }
</script>

<!-- The list drags with pointer events, so a native drop here always comes from outside. -->
<svelte:window ondragover={(e) => holdsLinks(e) && e.preventDefault()} ondrop={dropLinks} />

<div class="list-page" use:marquee>
  {#if results}
    <p class="meta" role="status">{tn('matchCount', results.count)}</p>
    {#each results.folders as f (f.id)}
      <FolderRow folder={f} {view} onopen={() => onopen(f.id)} />
    {/each}
    {#each results.groups as r (r.group.id)}
      <GroupView group={r.group} {view} shown={r.tabs} />
    {/each}
  {:else}
    {#if folder}<FolderHead {folder} {view} />{/if}
    {#each groups.slice(pageStart, pageEnd) as group (group.id)}
      <GroupView {group} {view} />
    {/each}
    {#if groups.length === 0}
      <p class={folder ? 'drop-hint' : 'empty'}>{folder ? t('emptyFolder') : t('emptyList')}</p>
    {/if}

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

    <!-- Keeps empty space in reach under a long list. It shows only while links are dragged. -->
    {#if !alone}<div class="list-end" data-next={groups[pageEnd]?.id}>{t('dropNewGroup')}</div>{/if}
  {/if}
</div>
