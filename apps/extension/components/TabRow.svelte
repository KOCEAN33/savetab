<script lang="ts">
  import type { ListView, Tab } from '@savetab/core';
  import { clickSelect } from '@/lib/row-select';
  import { editing, landed, menu, selection, toggleMenu } from '@/lib/ui.svelte';
  import { t } from '@/lib/i18n';
  import Icon from './Icon.svelte';
  import NotesField from './NotesField.svelte';
  import RowIcon from './RowIcon.svelte';
  import TitleField from './TitleField.svelte';

  let {
    tab,
    view,
    locked,
    onopen,
    ondelete,
  }: {
    tab: Tab;
    view: ListView;
    locked: boolean;
    onopen: (e: MouseEvent) => void;
    ondelete: () => void;
  } = $props();

  const settings = $derived(view.settings);
  const title = $derived(view.title(tab));
  const notes = $derived(view.notes(tab));

  function urlText(url: string): string {
    if (settings.urlDisplay === 'none') return '';
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return url;
    }
    if (settings.urlDisplay === 'domain') return u.hostname;
    if (settings.urlDisplay === 'abbreviated') return u.hostname + (u.pathname === '/' ? '' : u.pathname);
    return url;
  }

  function click(e: MouseEvent) {
    e.preventDefault();
    if (e.button === 0 && clickSelect(e, 'tab', tab.id)) return;
    onopen(e);
  }

  const shownUrl = $derived(urlText(tab.url));
</script>

<li
  class="tab"
  class:landed={landed.has(tab.id)}
  tabindex="-1"
  data-nav="tab"
  data-id={tab.id}
  data-drag={tab.id}
  data-selected={selection.has(tab.id) || undefined}
  aria-label={title || tab.url}
  onanimationend={() => landed.delete(tab.id)}
>
  <RowIcon id={tab.id} kind="tab" name={title || tab.url} {tab} />
  {#if editing.title === tab.id}
    <TitleField item={tab} {title} label={t('tabTitle')} />
  {:else}
    <a class="tab-link" href={tab.url} draggable="false" onclick={click} onauxclick={(e) => e.button === 1 && click(e)}
      >{title || tab.url}</a
    >
  {/if}
  {#if tab.star}<span class="star" title={t('starred')}><Icon name="star" /></span>{/if}
  {#if notes && editing.notes !== tab.id}<span class="tab-notes meta">{notes}</span>{/if}
  <span class="tab-end">
    {#if shownUrl}<span class="tab-url meta">{shownUrl}</span>{/if}
    <span class="tab-actions">
      <button
        class="icon-button"
        title={t('more')}
        aria-label={t('moreActionsFor', { name: title || tab.url })}
        aria-haspopup="menu"
        aria-expanded={menu.id === tab.id}
        onclick={(e) => toggleMenu(tab.id, e.currentTarget)}><Icon name="more" /></button
      >
      {#if !locked}
        <button class="icon-button tab-delete" title={t('delete')} aria-label={t('deleteItem', { name: title || tab.url })} onclick={ondelete}
          ><Icon name="close" /></button
        >
      {/if}
    </span>
  </span>
  {#if editing.notes === tab.id}
    <NotesField item={tab} {notes} />
  {/if}
</li>
