import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { defaultSettings, importAccountKey, keyProof, MemoryStore, sealOp, storeTabs, updateItem } from '@savetab/core';
import { unwrapWithPassphrase } from '@savetab/core/passphrase';

const SERVER_SCRIPT = path.resolve(import.meta.dirname, '../../server/scripts/e2e-server.sh');
/** Where a login ends. No browser opens it here: the test reads the code from the redirect. */
const REDIRECT = 'https://savetab-e2e.chromiumapp.org/';

/** A device's login, as `POST /v2/tokens` answers it. */
export interface Login {
  serverUrl: string;
  userId: string;
  deviceId: string;
  accessToken: string;
  refreshToken: string;
}

/**
 * Start the sync server of apps/server on a database of its own, with an issuer that logs everyone
 * in as one user. `redirects` are the extension redirect URIs a login window may end at.
 */
export async function startSyncServer(redirects: string[] = []): Promise<{ url: string; stop: () => Promise<void> }> {
  const proc = spawn(SERVER_SCRIPT, {
    env: { ...process.env, AUTH_REDIRECT_URIS: [REDIRECT, ...redirects].join(' ') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(proc, 'exit');
  const [url] = await Promise.race([
    once(createInterface(proc.stdout), 'line') as Promise<string[]>,
    exited.then(() => Promise.reject(new Error('the sync server stopped before it printed its URL'))),
  ]);
  return {
    url: url!,
    stop: async () => {
      proc.kill('SIGTERM');
      await exited;
    },
  };
}

/** Log in the way the extension's login window does, and return the device's account. */
export async function logIn(server: string, deviceName: string): Promise<Login> {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  let url = `${server}/v2/authorizations?${new URLSearchParams({ redirect_uri: REDIRECT, code_challenge: challenge, state: 'e2e' })}`;
  while (!url.startsWith(REDIRECT)) {
    const res = await fetch(url, { redirect: 'manual' });
    const next = res.headers.get('location');
    if (!next) throw new Error(`login stopped at ${url} with status ${res.status}`);
    url = next;
  }
  const res = await fetch(`${server}/v2/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code: new URL(url).searchParams.get('code'),
      code_verifier: verifier,
      device_name: deviceName,
    }),
  });
  if (!res.ok) throw new Error(`token: status ${res.status}`);
  const tokens = (await res.json()) as { access_token: string; refresh_token: string; user_id: string; device_id: string };
  return {
    serverUrl: server,
    userId: tokens.user_id,
    deviceId: tokens.device_id,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
  };
}

/** Read the account key of `login`'s user with `passphrase`, and prove it so the server lets the device sync. */
export async function unlockAccountKey(login: Login, passphrase: string): Promise<{ accountKey: number[]; generation: number }> {
  const call = async (path: string, init: RequestInit = {}) => {
    const headers = { authorization: `Bearer ${login.accessToken}`, 'content-type': 'application/json' };
    const res = await fetch(`${login.serverUrl}${path}`, { ...init, headers });
    if (!res.ok) throw new Error(`${path}: status ${res.status}`);
    return res;
  };
  const key = (await (await call('/v2/account-key')).json()) as {
    generation: number;
    wraps: { kind: string; kdf?: { alg: 'argon2id'; t: number; m: number; p: number; salt: string }; data: string }[];
  };
  const wire = key.wraps.find((w) => w.kind === 'passphrase')!;
  const wrap = { kdf: { ...wire.kdf!, salt: Buffer.from(wire.kdf!.salt, 'base64') }, data: Buffer.from(wire.data, 'base64') };
  const accountKey = await unwrapWithPassphrase(passphrase, login.userId, key.generation, wrap);
  const proof = Buffer.from(await keyProof(accountKey, key.generation)).toString('base64');
  await call('/v2/devices/current/key-proof', { method: 'POST', body: JSON.stringify({ generation: key.generation, proof }) });
  return { accountKey: [...accountKey], generation: key.generation };
}

/**
 * Push `count` ops as the device of `login`, sealed under `accountKey` at `generation`: one group
 * with one tab titled `title`, then renames of that group.
 */
export async function pushOps(
  login: Login,
  accountKey: number[],
  generation: number,
  title: string,
  count: number,
): Promise<void> {
  const store = new MemoryStore('e2e');
  const tab = { url: 'https://pushed.example/', title, favIconUrl: '' };
  const group = (await store.transact((tx) => storeTabs(tx, [tab], { ...defaultSettings, id: 'settings' })))!;
  while (store.log.length < count) await store.transact((tx) => updateItem(tx, group, { title: `n${store.log.length}` }));
  const key = await importAccountKey(new Uint8Array(accountKey), generation);
  for (let at = 0; at < count; at += 500) {
    const ops = await Promise.all(
      store.log.slice(at, at + 500).map(async (op) => ({
        id: op.opId,
        data: Buffer.from(await sealOp(key, login.userId, op)).toString('base64'),
      })),
    );
    const res = await fetch(`${login.serverUrl}/v2/ops`, {
      method: 'POST',
      headers: { authorization: `Bearer ${login.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ops }),
    });
    if (!res.ok) throw new Error(`push: status ${res.status}`);
  }
}

/** The `seq` of the user's snapshot on the server, or 0 when it holds none. */
export async function snapshotSeq(login: Login): Promise<number> {
  const res = await fetch(`${login.serverUrl}/v2/snapshot`, { headers: { authorization: `Bearer ${login.accessToken}` } });
  if (res.status === 404) return 0;
  if (!res.ok) throw new Error(`snapshot: status ${res.status}`);
  return ((await res.json()) as { seq: number }).seq;
}
