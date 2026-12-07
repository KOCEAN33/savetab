import { describe, expect, it } from 'vitest';
import { EXCLUDE_PREFIX, OP_VERSION, SYNC_FIELDS } from '../src/index';

/**
 * The sync fields of each op format. A build drops a field it does not sync, so its next sync
 * snapshot loses a field a newer build added under the same format. A change to the fields
 * therefore ships with a new `OP_VERSION`, which stops older builds at the first newer op.
 */
const FORMATS: Record<number, string> = {
  1: 'a240cc4a0df2e4f5a5066b9775fa698bd8b3e0b4f68df7b424e5be545cb6036c',
};

async function fieldsDigest(): Promise<string> {
  const kinds = Object.entries(SYNC_FIELDS)
    .map(([kind, fields]) => [kind, [...fields].sort()] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const text = JSON.stringify({ kinds, excludePrefix: EXCLUDE_PREFIX });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('op format', () => {
  it('changes OP_VERSION whenever the sync fields change', async () => {
    expect(await fieldsDigest(), 'SYNC_FIELDS changed: raise OP_VERSION and add its digest to FORMATS').toBe(
      FORMATS[OP_VERSION],
    );
  });
});
