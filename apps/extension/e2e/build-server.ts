import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Build the sync server once for the whole run. The workers read its path from `SAVETAB_E2E_SERVER`, which CI sets to a build it kept. */
export default function buildServer(): (() => void) | undefined {
  if (process.env.SAVETAB_E2E_SERVER) return undefined;
  const dir = mkdtempSync(path.join(tmpdir(), 'savetab-e2e-'));
  const bin = path.join(dir, 'savetab-e2e');
  execFileSync(path.resolve(import.meta.dirname, '../../server/scripts/build-e2e-server.sh'), [bin], { stdio: 'inherit' });
  process.env.SAVETAB_E2E_SERVER = bin;
  return () => rmSync(dir, { recursive: true });
}
