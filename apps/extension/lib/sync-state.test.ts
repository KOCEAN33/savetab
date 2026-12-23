import { describe, expect, it } from 'vitest';
import { syncStateOf, type SyncFacts } from './sync-state';

const facts = (patch: Partial<SyncFacts>): SyncFacts => ({ joined: true, status: { at: 5 }, okAt: 5, waiting: 0, skipped: 0, ...patch });
const kind = (patch: Partial<SyncFacts>) => syncStateOf(facts(patch)).kind;

// The states and the user's action in each are the table of docs/specs/ui-constraints.md.
describe('sync state', () => {
  it('is out without an account, whatever else is stored', () => {
    expect(kind({ joined: false, status: undefined, waiting: 9 })).toBe('out');
  });

  it('is synced when the last cycle succeeded and nothing waits', () => {
    expect(kind({})).toBe('synced');
  });

  it('is pending while changes wait, and before the first cycle has ended', () => {
    expect(kind({ waiting: 3 })).toBe('pending');
    expect(kind({ status: undefined, okAt: undefined })).toBe('pending');
  });

  it('is partial when pulled changes did not open', () => {
    expect(kind({ skipped: 2 })).toBe('partial');
  });

  it('names each failure over waiting changes', () => {
    const failed = (error: 'signedOut' | 'rejoin' | 'clockAhead' | 'unreachable' | 'failed') => kind({ status: { at: 9, error }, waiting: 3 });
    expect(failed('signedOut')).toBe('signedOut');
    expect(failed('rejoin')).toBe('rejoin');
    expect(failed('clockAhead')).toBe('clockAhead');
    expect(failed('unreachable')).toBe('down');
    expect(failed('failed')).toBe('down');
  });
});
