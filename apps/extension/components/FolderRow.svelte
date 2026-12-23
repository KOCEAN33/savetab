<script lang="ts">
  import type { Folder, ListView } from '@savetab/core';
  import { t, tn } from '@/lib/i18n';
  import { folderName } from '@/lib/names';

  let { folder, view, onopen }: { folder: Folder; view: ListView; onopen: () => void } = $props();
</script>

<!-- A folder among search results. Opening it clears the search. -->
<p class="folder-result">
  <button class="link-button" onclick={onopen}>{t('folderTitle', { name: folderName(view, folder) })}</button>
  <span class="meta">{tn('linkCount', view.tabCount(folder.id))}</span>
</p>
