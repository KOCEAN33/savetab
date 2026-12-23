<script lang="ts">
  import { t } from '@/lib/i18n';
  import { route, signIn } from '@/lib/route.svelte';
  import { STOPPED, type SyncState } from '@/lib/sync-state';
  import { stateLabel } from '@/lib/sync-text';

  let { state, onopen }: { state: SyncState; onopen: () => void } = $props();

  const STEPS = { waiting: 'syncSigningIn', create: 'syncCreateTitle', join: 'syncJoinTitle' } as const;
</script>

{#if signIn.step}
  <button class="sync-state" onclick={onopen}>{t(STEPS[signIn.step])}</button>
{:else if state.kind === 'out'}
  <button
    class="button"
    onclick={() => {
      onopen();
      signIn.asked = true;
    }}>{t('syncSignIn')}</button
  >
{:else}
  <button class="sync-state" class:stopped={STOPPED.has(state.kind) && route.view !== 'settings'} onclick={onopen}>{stateLabel(state)}</button>
{/if}
