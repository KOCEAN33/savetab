<script lang="ts">
  import { signIn } from '@/lib/route.svelte';
  import { STOPPED, syncNow, type SyncState } from '@/lib/sync-state';
  import { stoppedText } from '@/lib/sync-text';

  let { state: sync, onopen }: { state: SyncState; onopen: () => void } = $props();

  const words = $derived(stoppedText(sync));
  let busy = $state(false);

  async function fix() {
    if (sync.kind === 'signedOut' || sync.kind === 'rejoin') {
      signIn.asked = sync.kind === 'signedOut';
      onopen();
      return;
    }
    busy = true;
    await syncNow().finally(() => (busy = false));
  }
</script>

{#if STOPPED.has(sync.kind)}
  <div class="sync-bar" role="alert">
    <span>{words.text}</span>
    <button class="button" disabled={busy} onclick={fix}>{words.action}</button>
  </div>
{/if}
