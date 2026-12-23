<script lang="ts">
  import { updateItem, type Group, type ListView, type Tab } from '@savetab/core';
  import { t } from '@/lib/i18n';
  import { groupName, groupSince, sinceAndSize, states } from '@/lib/names';
  import { clickIntent, restoreGroup, restoreTab } from '@/lib/restore';
  import { clickSelect } from '@/lib/row-select';
  import { act, editing, menu, openSelectMenu, selection, targets, toggleMenu, trash } from '@/lib/ui.svelte';
  import Icon from './Icon.svelte';
  import NotesField from './NotesField.svelte';
  import TabRow from './TabRow.svelte';
  import TitleField from './TitleField.svelte';

  let {
    group,
    view,
    shown,
  }: {
    group: Group;
    view: ListView;
    /** Search results show only the matching links. */
    shown?: Tab[];
  } = $props();

  const all = $derived(view.tabs(group.id));
  const tabs = $derived(shown ?? all);
  const settings = $derived(view.settings);

  /** With its links in view an unnamed group needs no stand-in name, so its time and size lead. */
  const bare = $derived(!group.title && !group.collapsed);
  const label = $derived(bare ? groupSince(view, group) : groupName(view, group));
  const meta = $derived([...(bare ? [] : [sinceAndSize(view, group)]), ...states(group)].join(', '));

  function labelClick(e: MouseEvent) {
    if (clickSelect(e, 'group', group.id)) return;
    if (settings.groupTitleClick === 'edit') editing.title = group.id;
    else void restoreGroup(tabs, clickIntent(e, settings), settings, group);
  }
</script>

<section class="group" data-group={group.id} aria-label={label}>
  <div
    class="group-head"
    tabindex="0"
    role="treeitem"
    aria-selected={selection.has(group.id)}
    aria-expanded={!group.collapsed}
    aria-label={label}
    data-nav="group"
    data-id={group.id}
    data-drag={group.id}
    oncontextmenu={(e) => openSelectMenu(e, group.id)}
  >
    <button
      class="icon-button fold"
      class:folded={group.collapsed}
      title={t(group.collapsed ? 'expand' : 'collapse')}
      aria-label={t(group.collapsed ? 'expand' : 'collapse')}
      aria-expanded={!group.collapsed}
      onclick={() => act((tx) => updateItem(tx, group.id, { collapsed: !group.collapsed }))}><Icon name="chevron" /></button
    >
    {#if editing.title === group.id}
      <TitleField item={group} title={group.title} label={t('groupName')} />
    {:else}
      <button
        class="group-label"
        class:weak={!group.title}
        title={!group.title && settings.groupTitleClick === 'edit' ? t('nameHint') : undefined}
        onclick={labelClick}>{label}</button
      >
    {/if}
    <span class="meta" title={t('createdAt', { date: new Date(group.createdAt).toLocaleString() })}>{meta}</span>
    <button class="link-button restore-all" onclick={(e) => restoreGroup(tabs, clickIntent(e, settings), settings, group)}
      >{t('restoreAll')}</button
    >
    <button
      class="icon-button"
      title={t('menuMore')}
      aria-label={t('menuMore')}
      aria-haspopup="menu"
      aria-expanded={menu.id === group.id}
      onclick={(e) => toggleMenu(group.id, e.currentTarget)}><Icon name="more" /></button
    >
  </div>
  {#if editing.notes === group.id}
    <NotesField item={group} notes={group.notes} />
  {:else if group.notes}
    <p class="notes meta">{group.notes}</p>
  {/if}

  {#if !group.collapsed}
    <ul class="tabs">
      {#each tabs as tab (tab.id)}
        <TabRow
          {tab}
          {view}
          locked={group.locked}
          onopen={(e) => restoreTab(tab, clickIntent(e, settings))}
          ondelete={() => trash(targets(view, tab.id))}
        />
      {/each}
    </ul>
    {#if all.length === 0}<p class="drop-hint">{t('dropLinksHere')}</p>{/if}
  {/if}
</section>
