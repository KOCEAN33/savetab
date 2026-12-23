import { browser } from 'wxt/browser';
import {
  CryptoError,
  decodeRecoveryKey,
  encodeRecoveryKey,
  importAccountKey,
  keyProof,
  randomKey,
  sealSnapshot,
  unwrapWithRecoveryKey,
  wrapWithRecoveryKey,
} from '@savetab/core';
import {
  PASSPHRASE_MAX_LENGTH,
  PASSPHRASE_MIN_LENGTH,
  PassphraseLengthError,
  unwrapWithPassphrase,
  wrapWithPassphrase,
  type PassphraseKdf,
  type PassphraseWrap,
} from '@savetab/core/passphrase';
import { joinSync, leaveSync, saveResetKey, snapshotSource, syncAccount, type SyncAccount } from './db';
import { catchUp, client, fromBase64, listAll, requestTokens, SyncError, toBase64, type Login } from './sync';

export type AccountErrorCode =
  | 'loginFailed'
  | 'wrongPassphrase'
  | 'wrongRecoveryKey'
  | 'passphraseLength'
  | 'passphraseMismatch'
  | 'serverFailed';

export const PASSPHRASE_LENGTH = { min: PASSPHRASE_MIN_LENGTH, max: PASSPHRASE_MAX_LENGTH };

/** A failure the sync steps show in their own words. */
export class AccountError extends Error {
  constructor(readonly code: AccountErrorCode) {
    super(code);
  }
}

/** The code the sync steps show for any failure of an account step. */
export function accountErrorCode(err: unknown): AccountErrorCode {
  if (err instanceof AccountError) return err.code;
  if (err instanceof PassphraseLengthError) return 'passphraseLength';
  return 'serverFailed';
}

export interface Device {
  id: string;
  name: string;
  createdAt: number;
  current: boolean;
}

/** The `Device`, `Wrap`, and `AccountKey` of `apps/server/api/openapi.yaml`, less the fields no caller reads. Binary fields are base64. */
interface WireDevice {
  id: string;
  name: string;
  created_at: string;
  current: boolean;
}
interface WireWrap {
  kind: 'passphrase' | 'recovery';
  kdf?: Omit<PassphraseKdf, 'salt'> & { salt: string };
  data: string;
}
interface WireAccountKey {
  generation: number;
  wraps: WireWrap[];
}

const base64Url = (bytes: Uint8Array) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const json = (method: string, value: unknown): RequestInit => ({ method, body: JSON.stringify(value) });

/** The owner's sync server. Every device syncs through it. */
export const SYNC_SERVER = 'https://savetab.lab.hiriri.com';

/** An e2e build syncs through the local test server its fixture stores under this key. */
export const E2E_SERVER_KEY = 'e2eSyncServer';

async function syncServer(): Promise<string> {
  if (import.meta.env.MODE !== 'e2e') return SYNC_SERVER;
  const stored = await browser.storage.local.get(E2E_SERVER_KEY);
  return (stored[E2E_SERVER_KEY] as string | undefined) ?? SYNC_SERVER;
}

/**
 * Open the server's login window and trade the code it ends with for this device's tokens. The
 * browser has no way to close that window, so a canceled login that still ends makes no device.
 */
export async function logIn(deviceName: string, canceled: AbortSignal): Promise<Login> {
  const server = { serverUrl: await syncServer() };
  const verifier = base64Url(randomKey());
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const state = base64Url(randomKey());
  const query = new URLSearchParams({
    redirect_uri: browser.identity.getRedirectURL(),
    code_challenge: base64Url(new Uint8Array(digest)),
    state,
  });
  // It rejects when the user closes the window or the server is not reachable.
  const landed = await browser.identity
    .launchWebAuthFlow({ url: `${server.serverUrl}/v2/authorizations?${query}`, interactive: true })
    .catch(() => undefined);
  const answer = new URL(landed ?? 'about:blank').searchParams;
  const code = answer.get('code');
  if (canceled.aborted || !code || answer.get('state') !== state) throw new AccountError('loginFailed');
  const grant = { grant_type: 'authorization_code', code, code_verifier: verifier, device_name: deviceName };
  return { ...server, ...(await requestTokens(server, grant)) };
}

/** The account key's wraps at its current generation, or undefined when no device has made the key yet. */
async function readAccountKey(login: Login): Promise<WireAccountKey | undefined> {
  try {
    return await client(login)<WireAccountKey>('/v2/account-key');
  } catch (err) {
    if (err instanceof SyncError && err.status === 404) return undefined;
    throw err;
  }
}

export async function accountHasKey(login: Login): Promise<boolean> {
  return (await readAccountKey(login)) !== undefined;
}

function wireWrap(kind: WireWrap['kind'], wrap: PassphraseWrap | Uint8Array): WireWrap {
  if (wrap instanceof Uint8Array) return { kind, data: toBase64(wrap) };
  return { kind, kdf: { ...wrap.kdf, salt: toBase64(wrap.kdf.salt) }, data: toBase64(wrap.data) };
}

/** Both wraps of a new account key at `generation`, with its key proof, as `PUT /v2/account-key` and the reset take them. Returns the recovery key as the user writes it down. */
async function newKeyBody(login: Login, passphrase: string, accountKey: Uint8Array, generation: number) {
  const recoveryKey = randomKey();
  const body = {
    generation,
    wraps: [
      wireWrap('passphrase', await wrapWithPassphrase(passphrase, login.userId, generation, accountKey)),
      wireWrap('recovery', await wrapWithRecoveryKey(recoveryKey, login.userId, generation, accountKey)),
    ],
    proof: toBase64(await keyProof(accountKey, generation)),
  };
  return { body, recoveryKey: encodeRecoveryKey(recoveryKey) };
}

/**
 * Join with the account key of `generation`. A device that rejoins has stored its account, whose
 * tokens a refresh during the unwrap may have replaced, so those tokens win over the ones `login` holds.
 */
async function join(login: Login, accountKey: Uint8Array, generation: number): Promise<void> {
  const stored = await syncAccount();
  const tokens = stored?.deviceId === login.deviceId ? stored : login;
  const { serverUrl, userId, deviceId } = login;
  const { accessToken, refreshToken } = tokens;
  await joinSync({ serverUrl, userId, deviceId, accessToken, refreshToken, accountKey, keyGeneration: generation });
}

/**
 * Set up the account's first device: make the account key, store it on the server wrapped by the
 * passphrase and by a new recovery key, and join. Returns the recovery key as the user writes it down. Nothing keeps it.
 */
export async function createAccountKey(login: Login, passphrase: string): Promise<string> {
  const accountKey = randomKey();
  const { body, recoveryKey } = await newKeyBody(login, passphrase, accountKey, 1);
  await client(login)('/v2/account-key', json('PUT', body));
  await join(login, accountKey, 1);
  return recoveryKey;
}

/** Show the server the account key, so it lets this device sync, then join. */
async function proveAndJoin(login: Login, accountKey: Uint8Array, generation: number): Promise<void> {
  const proof = toBase64(await keyProof(accountKey, generation));
  await client(login)('/v2/devices/current/key-proof', json('POST', { generation, proof }));
  await join(login, accountKey, generation);
}

async function currentKey(login: Login): Promise<WireAccountKey> {
  const key = await readAccountKey(login);
  if (!key) throw new AccountError('serverFailed');
  return key;
}

const wrapOf = (key: WireAccountKey, kind: WireWrap['kind']) => {
  const wrap = key.wraps.find((w) => w.kind === kind);
  if (!wrap) throw new AccountError('serverFailed');
  return wrap;
};

/** Join, or join again after a reset, by the account's passphrase. */
export async function joinByPassphrase(login: Login, passphrase: string): Promise<void> {
  const key = await currentKey(login);
  const wire = wrapOf(key, 'passphrase');
  if (!wire.kdf) throw new AccountError('serverFailed');
  const wrap = { kdf: { ...wire.kdf, salt: fromBase64(wire.kdf.salt) }, data: fromBase64(wire.data) };
  let accountKey;
  try {
    accountKey = await unwrapWithPassphrase(passphrase, login.userId, key.generation, wrap);
  } catch (err) {
    throw err instanceof CryptoError ? new AccountError('wrongPassphrase') : err;
  }
  await proveAndJoin(login, accountKey, key.generation);
}

/** Join, or join again after a reset, by the recovery key as the user typed it. */
export async function joinByRecoveryKey(login: Login, typed: string): Promise<void> {
  const key = await currentKey(login);
  const data = fromBase64(wrapOf(key, 'recovery').data);
  let accountKey;
  try {
    accountKey = await unwrapWithRecoveryKey(decodeRecoveryKey(typed), login.userId, key.generation, data);
  } catch (err) {
    throw err instanceof CryptoError ? new AccountError('wrongRecoveryKey') : err;
  }
  await proveAndJoin(login, accountKey, key.generation);
}

/** Replace the passphrase wrap of the account key this device holds. */
export async function changePassphrase(account: SyncAccount, passphrase: string): Promise<void> {
  const { accountKey, keyGeneration: generation, userId } = account;
  const wire = wireWrap('passphrase', await wrapWithPassphrase(passphrase, userId, generation, accountKey));
  await client(account)(
    '/v2/account-key/wraps/passphrase',
    json('PUT', { generation, kdf: wire.kdf, data: wire.data }),
  );
}

/** Replace the recovery wrap, so the old recovery key stops opening the account. Returns the new key as the user writes it down. */
export async function newRecoveryKey(account: SyncAccount): Promise<string> {
  const { accountKey, keyGeneration: generation, userId } = account;
  const recoveryKey = randomKey();
  const data = toBase64(await wrapWithRecoveryKey(recoveryKey, userId, generation, accountKey));
  await client(account)('/v2/account-key/wraps/recovery', json('PUT', { generation, data }));
  return encodeRecoveryKey(recoveryKey);
}

/** How many times a reset pulls again after another device's push moved the log's next seq. */
const RESET_TRIES = 3;

/**
 * Replace the account key with a new generation whose wraps open with `passphrase` and a new
 * recovery key, and replace the server's log with a snapshot of this device's list. Every other
 * device stops syncing until it joins again. Returns the recovery key as the user writes it down.
 */
export async function resetEncryption(account: SyncAccount, passphrase: string): Promise<string> {
  const generation = account.keyGeneration + 1;
  const accountKey = randomKey();
  const { body, recoveryKey } = await newKeyBody(account, passphrase, accountKey, generation);
  const dataKey = await importAccountKey(accountKey, generation);
  for (let tries = 1; ; tries++) {
    await catchUp(account);
    const { seq: cursor, records } = await snapshotSource();
    // The snapshot is sealed for its seq, which the server takes only as the log's next one.
    const seq = cursor + 1;
    const data = toBase64(await sealSnapshot(dataKey, account.userId, seq, records));
    try {
      await client(account)('/v2/account-key/reset', json('POST', { ...body, snapshot: { seq, data } }));
    } catch (err) {
      if (err instanceof SyncError && err.status === 409 && tries < RESET_TRIES) continue;
      throw err;
    }
    await saveResetKey(accountKey, generation, seq);
    return recoveryKey;
  }
}

export async function listDevices(account: SyncAccount): Promise<Device[]> {
  const devices = await listAll<WireDevice>(client(account), '/v2/devices', 'devices');
  return devices.map((d) => ({ id: d.id, name: d.name, createdAt: Date.parse(d.created_at), current: d.current }));
}

export async function revokeDevice(account: Login, id: string): Promise<void> {
  await client(account)(`/v2/devices/${id}`, { method: 'DELETE' });
}

/** Leave the account on this device. The server forgets the device when it is reachable and still knows it. */
export async function signOut(account: SyncAccount): Promise<void> {
  await revokeDevice(account, account.deviceId).catch((err: unknown) => console.warn('sign out', err));
  await leaveSync();
}
