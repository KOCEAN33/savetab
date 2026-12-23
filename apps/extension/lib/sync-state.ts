import { browser } from 'wxt/browser';
import { outboxCount, skippedCount, syncAccount, syncedAt, syncStatus, type SyncStatus } from './db';

/** What the stored sync records say. `okAt` is the time of the last cycle that succeeded. */
export interface SyncFacts {
  joined: boolean;
  status: SyncStatus | undefined;
  okAt: number | undefined;
  /** Changes made here that the server does not hold yet. */
  waiting: number;
  /** Changes of other devices that this device could not open. */
  skipped: number;
}

export type SyncKind = 'out' | 'synced' | 'pending' | 'partial' | 'down' | 'clockAhead' | 'signedOut' | 'rejoin';

export type SyncState = SyncFacts & { kind: SyncKind };

function kindOf({ joined, status, waiting, skipped }: SyncFacts): SyncKind {
  if (!joined) return 'out';
  if (status?.error) return status.error === 'unreachable' || status.error === 'failed' ? 'down' : status.error;
  if (!status || waiting > 0) return 'pending';
  return skipped > 0 ? 'partial' : 'synced';
}

export function syncStateOf(facts: SyncFacts): SyncState {
  return { ...facts, kind: kindOf(facts) };
}

/** The states that stopped sync. Every screen but settings shows them as a bar. */
export const STOPPED: ReadonlySet<SyncKind> = new Set(['down', 'clockAhead', 'signedOut', 'rejoin']);

/** Read the state from the database. Run it in a `liveQuery` to follow the background's cycles. */
export async function readSyncState(): Promise<SyncState> {
  const [account, status, okAt, waiting, skipped] = await Promise.all([
    syncAccount(),
    syncStatus(),
    syncedAt(),
    outboxCount(),
    skippedCount(),
  ]);
  return syncStateOf({ joined: account !== undefined, status, okAt, waiting, skipped });
}

/** The message a page sends to have the background run a cycle at once. */
export const SYNC_NOW = 'sync-now';

/** Ask the background for a cycle now. It settles when the cycle has ended and its result is stored. */
export async function syncNow(): Promise<void> {
  await browser.runtime.sendMessage(SYNC_NOW);
}
