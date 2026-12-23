<script lang="ts">
  import type { Id, ListView } from '@savetab/core';
  import { t } from '@/lib/i18n';
  import type { View } from '@/lib/route.svelte';

  let {
    view,
    place,
    shown,
    onopen,
  }: {
    view: ListView;
    /** The open folder or group, null for "Unsorted". */
    place: Id | null;
    /** The screen beside the tree, or null for the list at `place`. */
    shown: View | 'search' | null;
    onopen: (to: View | Id | null) => void;
  } = $props();

  const folders = $derived(view.children(null).filter((i) => i.kind === 'folder'));
</script>

{#snippet link(to: View | Id | null, name: string, current: boolean)}
  <button class="tree-row" aria-current={current ? 'page' : undefined} onclick={() => onopen(to)}>{name}</button>
{/snippet}

<nav class="tree" aria-label={t('navLabel')}>
  {@render link(null, t('unsorted'), shown === null && place === null)}
  <hr />
  {#each folders as f (f.id)}
    {@render link(f.id, f.title || t('untitledFolder'), shown === null && place === f.id)}
  {/each}
  <hr />
  {@render link('trash', t('trash'), shown === 'trash')}
  {@render link('io', t('importExport'), shown === 'io')}
  {@render link('settings', t('options'), shown === 'settings')}
</nav>
