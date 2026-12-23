<script lang="ts">
  import type { Folder, ListView } from '@savetab/core';
  import { t } from '@/lib/i18n';
  import { folderName, states } from '@/lib/names';
  import { editing, menu, toggleMenu } from '@/lib/ui.svelte';
  import Icon from './Icon.svelte';
  import NotesField from './NotesField.svelte';
  import TitleField from './TitleField.svelte';

  let { folder, view }: { folder: Folder; view: ListView } = $props();

  const name = $derived(folderName(view, folder));
</script>

<div class="folder-head">
  {#if editing.title === folder.id}
    <TitleField item={folder} title={folder.title} label={t('folderName')} />
  {:else}
    <h1><button class="folder-title" onclick={() => (editing.title = folder.id)}>{t('folderTitle', { name })}</button></h1>
  {/if}
  <span class="meta">{states(folder).join(', ')}</span>
  <button
    class="link-button"
    aria-haspopup="menu"
    aria-expanded={menu.id === folder.id && menu.sort}
    onclick={(e) => toggleMenu(folder.id, e.currentTarget, true)}>{t('sort')}</button
  >
  <button
    class="icon-button"
    title={t('menuMore')}
    aria-label={t('moreActionsFor', { name })}
    aria-haspopup="menu"
    aria-expanded={menu.id === folder.id && !menu.sort}
    onclick={(e) => toggleMenu(folder.id, e.currentTarget)}><Icon name="more" /></button
  >
</div>
{#if editing.notes === folder.id}
  <NotesField item={folder} notes={folder.notes} />
{:else if folder.notes}
  <p class="notes meta">{folder.notes}</p>
{/if}
