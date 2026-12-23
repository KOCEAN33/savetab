<script lang="ts">
  import { TOP, type Id, type ListView, type Place } from '@savetab/core';
  import { groupsOf } from '@/lib/drop-target';
  import { t } from '@/lib/i18n';
  import { allFolders, folderName, itemName } from '@/lib/names';
  import { chooser, placeAt } from '@/lib/ui.svelte';

  let { view }: { view: ListView } = $props();

  let dialog = $state<HTMLDialogElement>();
  let query = $state('');

  interface Target {
    id: Id | null;
    path: string;
    place: Place;
  }

  /** Links go into a group, or into a new one in a folder. Groups go into folders. */
  const targets = $derived.by(() => {
    if (!chooser.mode) return [];
    const links = view.get(chooser.ids[0]!)?.kind === 'tab';
    const parents = [
      { id: null, name: t('unsorted') },
      ...allFolders(view).map((f) => ({ id: f.id, name: folderName(view, f) })),
    ];
    const out = parents.flatMap(({ id, name }): Target[] => [
      {
        id,
        path: links ? t('newGroupPlace', { where: name }) : name,
        place: { parentId: id, before: id === null || links ? TOP : null, newGroup: links },
      },
      ...(links ? groupsOf(view, id) : [])
        .filter((g) => g.kind === 'group' && !g.locked)
        .map((g) => ({ id: g.id, path: `${name} / ${itemName(view, g)}`, place: { parentId: g.id, before: null } })),
    ]);
    const q = query.trim().toLowerCase();
    return q ? out.filter((x) => x.path.toLowerCase().includes(q)) : out;
  });

  $effect(() => {
    if (chooser.mode && !dialog?.open) {
      query = '';
      dialog?.showModal();
    }
  });

  function close() {
    chooser.mode = null;
    chooser.ids = [];
    dialog?.close();
  }

  function choose(target: Target) {
    const { ids, mode } = chooser;
    close();
    void placeAt(view, ids, target.place, mode === 'copy');
  }
</script>

<dialog class="dialog" bind:this={dialog} aria-label={chooser.mode === 'copy' ? t('copyTo') : t('moveTo')} onclose={close}>
  <h2>{chooser.mode === 'copy' ? t('copyTo') : t('moveTo')}</h2>
  <input type="text" aria-label={t('findLocation')} placeholder={t('findLocation')} bind:value={query} />
  <ul class="dialog-list">
    {#each targets as target (target.id ?? '')}
      <li><button class="link-button" onclick={() => choose(target)}>{target.path}</button></li>
    {:else}
      <li class="meta">{t('noLocation')}</li>
    {/each}
  </ul>
  <button class="button" onclick={close}>{t('cancel')}</button>
</dialog>
