<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import { browser, type Browser } from 'wxt/browser';
  import {
    exportText,
    importBookmarks,
    importGroups,
    parseImportText,
    type BookmarkFolder,
    type Id,
    type ListView,
  } from '@savetab/core';
  import { transact } from '@/lib/db';
  import { groupsOf } from '@/lib/drop-target';
  import { t, tn } from '@/lib/i18n';
  import { linksFromHtml } from '@/lib/links-in';
  import { allFolders, folderName, itemName } from '@/lib/names';

  let { view }: { view: ListView } = $props();

  /** "Unsorted" first, then every folder. */
  const folders = $derived([
    { id: null, name: t('unsorted') },
    ...allFolders(view).map((f) => ({ id: f.id, name: folderName(view, f) })),
  ]);

  const EVERYWHERE = 'everywhere';
  const UNSORTED = 'unsorted';
  let chosenSource = $state<Id>(EVERYWHERE);
  const sources = $derived([
    { id: EVERYWHERE, name: t('everywhere') },
    ...folders.flatMap(({ id, name }) => [
      { id: id ?? UNSORTED, name },
      ...groupsOf(view, id).map((g) => ({ id: g.id, name: `${name} / ${itemName(view, g)}` })),
    ]),
  ]);
  // A place trashed since it was chosen is no longer listed.
  const source = $derived(sources.some((s) => s.id === chosenSource) ? chosenSource : EVERYWHERE);
  const exportedGroups = $derived.by(() => {
    if (source === EVERYWHERE) return view.groups(null);
    if (source === UNSORTED) return groupsOf(view, null);
    const item = view.get(source);
    return item?.kind === 'group' ? [item] : view.groups(source);
  });

  const exported = $derived(
    exportText(exportedGroups.map((g) => view.tabs(g.id).map((t) => ({ url: t.url, title: view.title(t) })))),
  );
  let copiedText = $state<string>();

  async function copyExport() {
    const text = exported;
    await navigator.clipboard.writeText(text);
    copiedText = text;
  }

  let input = $state('');
  let result = $state('');
  let chosenFolder = $state<Id | null>(null);
  const destination = $derived(folders.some((f) => f.id === chosenFolder) ? chosenFolder : null);

  async function runImport() {
    const groups = parseImportText(input);
    const count = groups.reduce((n, g) => n + g.length, 0);
    if (count === 0) {
      result = t('noLinksFound');
      return;
    }
    await transact((tx) => importGroups(tx, groups.map((g) => g.map((t) => ({ ...t, favIconUrl: '' }))), destination));
    result = t('imported', { tabs: tn('tabCount', count), groups: tn('groupCount', groups.length) });
    input = '';
  }

  /** A rich text paste becomes `URL | Title` lines for its links. Plain text pastes as usual. */
  function pasteRich(e: ClipboardEvent) {
    const el = e.currentTarget as HTMLTextAreaElement;
    const links = linksFromHtml(e.clipboardData?.getData('text/html') ?? '');
    if (links.length === 0) return;
    e.preventDefault();
    input = input.slice(0, el.selectionStart) + exportText([links]).trimEnd() + input.slice(el.selectionEnd);
    result = '';
  }

  type BookmarkNode = Browser.bookmarks.BookmarkTreeNode;

  let bookmarkRoots = $state<BookmarkNode[] | null>(null);
  const chosen = new SvelteSet<string>();

  /** `bookmarks` is optional, so the request runs first in the click, while the user gesture lasts. */
  async function loadBookmarks() {
    if (!(await browser.permissions.request({ permissions: ['bookmarks'] }))) {
      result = t('bookmarksRefused');
      return;
    }
    bookmarkRoots = (await browser.bookmarks.getTree())[0]?.children ?? [];
    result = '';
  }

  const isFolder = (n: BookmarkNode) => n.url === undefined;

  function toFolder(n: BookmarkNode): BookmarkFolder {
    const children = n.children ?? [];
    return {
      title: n.title,
      links: children.filter((c) => !isFolder(c)).map((c) => ({ url: c.url!, title: c.title, favIconUrl: '' })),
      folders: children.filter(isFolder).map(toFolder),
    };
  }

  async function importChosen() {
    const picked: BookmarkNode[] = [];
    const walk = (nodes: BookmarkNode[]) => {
      for (const n of nodes.filter(isFolder)) {
        // A chosen folder brings its sub-folders along.
        if (chosen.has(n.id)) picked.push(n);
        else walk(n.children ?? []);
      }
    };
    walk(bookmarkRoots ?? []);
    if (picked.length === 0) return;
    await transact(async (tx) => {
      for (const n of [...picked].reverse()) await importBookmarks(tx, toFolder(n));
    });
    result = t('importedFolders', { folders: tn('folderCount', picked.length) });
    chosen.clear();
  }

  /** Chrome only. The API appears once the optional permission is granted. */
  const hasReadingList = !import.meta.env.FIREFOX;
  async function importReadingList() {
    if (!(await browser.permissions.request({ permissions: ['readingList'] }))) {
      result = t('readingListRefused');
      return;
    }
    const entries = await browser.readingList.query({});
    if (entries.length === 0) {
      result = t('readingListEmpty');
      return;
    }
    await transact((tx) => importGroups(tx, [entries.map((e) => ({ url: e.url, title: e.title, favIconUrl: '' }))], destination));
    result = t('imported', { tabs: tn('tabCount', entries.length), groups: tn('groupCount', 1) });
  }
</script>

{#snippet folderTree(nodes: BookmarkNode[], within: boolean)}
  <ul class="bookmark-tree">
    {#each nodes.filter(isFolder) as n (n.id)}
      <li>
        <label>
          <input
            type="checkbox"
            checked={within || chosen.has(n.id)}
            disabled={within}
            onchange={(e) => (e.currentTarget.checked ? chosen.add(n.id) : chosen.delete(n.id))}
          />
          {n.title}
        </label>
        {@render folderTree(n.children ?? [], within || chosen.has(n.id))}
      </li>
    {/each}
  </ul>
{/snippet}

<section class="io" aria-label={t('importExport')}>
  <h2>{t('importTitle')}</h2>
  <textarea
    class="io-text"
    rows="5"
    aria-label={t('linksToImport')}
    placeholder={t('importPlaceholder')}
    bind:value={input}
    oninput={() => (result = '')}
    onpaste={pasteRich}
  ></textarea>
  <p class="io-actions">
    <label class="io-place">
      {t('importInto')}
      <select value={destination ?? ''} onchange={(e) => (chosenFolder = e.currentTarget.value || null)}>
        {#each folders as f (f.id)}<option value={f.id ?? ''}>{f.name}</option>{/each}
      </select>
    </label>
    <button class="link-button" onclick={runImport}>{t('import')}</button>
    <button class="link-button" onclick={loadBookmarks}>{t('importBookmarks')}</button>
    {#if hasReadingList}
      <button class="link-button" onclick={importReadingList}>{t('importReadingList')}</button>
    {/if}
  </p>
  <p class="io-status" role="status">{result}</p>

  {#if bookmarkRoots}
    <div class="bookmarks">
      <p class="meta">{t('bookmarksHint')}</p>
      {@render folderTree(bookmarkRoots, false)}
      <button class="button button-primary" disabled={chosen.size === 0} onclick={importChosen}>{t('importChosenFolders')}</button>
    </div>
  {/if}

  <h2>{t('exportTitle')}</h2>
  <textarea class="io-text" rows="5" readonly aria-label={t('exportedLinks')} value={exported}></textarea>
  <p class="io-actions">
    <label class="io-place">
      {t('exportFrom')}
      <select value={source} onchange={(e) => (chosenSource = e.currentTarget.value)}>
        {#each sources as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
      </select>
    </label>
    <button class="link-button" onclick={copyExport}>{copiedText === exported ? t('copied') : t('copy')}</button>
  </p>
</section>
