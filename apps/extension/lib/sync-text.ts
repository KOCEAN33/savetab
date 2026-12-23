import { t, tn } from './i18n';
import type { SyncState } from './sync-state';

/** The sync state in a few words, for the header and the head of the settings screen. */
export function stateLabel(s: SyncState): string {
  switch (s.kind) {
    case 'out':
      return t('syncSignIn');
    case 'synced':
      return t('syncSynced');
    case 'pending':
      return s.waiting > 0 ? tn('syncPending', s.waiting) : t('syncFirst');
    case 'partial':
      return tn('syncPartial', s.skipped);
    case 'down':
      return t('syncDown');
    case 'clockAhead':
      return t('syncClock');
    case 'signedOut':
      return t('syncOut');
    case 'rejoin':
      return t('syncRejoin');
  }
}

/** Date and time in the page language, such as "Dec 22, 2026, 6:40 PM". */
export const dateTime = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });

/** The line under the label of a state that needs nothing from the user. */
export function restingText(s: SyncState): string {
  if (s.kind === 'partial') return tn('syncPartialText', s.skipped);
  return s.okAt === undefined ? t('syncStatusNever') : t('syncStatusOk', { date: dateTime(s.okAt) });
}

/** What a state in `STOPPED` means for the user, and the words on its one action. */
export function stoppedText(s: SyncState): { text: string; action: string } {
  switch (s.kind) {
    case 'signedOut':
      return { text: t('syncOutText'), action: t('syncSignInAgain') };
    case 'rejoin':
      return { text: t('syncRejoinText'), action: t('syncEnterPassphrase') };
    case 'clockAhead':
      return { text: t('syncClockText'), action: t('syncRetry') };
    default: {
      const text = s.okAt === undefined ? t('syncDownNeverText') : t('syncDownText', { date: dateTime(s.okAt) });
      return { text, action: t('syncRetry') };
    }
  }
}
