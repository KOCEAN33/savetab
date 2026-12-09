import { argon2id } from 'hash-wasm';
import type { ItemRecord, Op } from './model';
import type { ShareContent } from './textio';

/**
 * Client-side encryption for sync, on WebCrypto and hash-wasm's Argon2id. The key hierarchy and the
 * formats are in docs/plans/passphrase-keys.md. The server stores what these functions seal and can
 * open none of it.
 */

/** A blob, key, passphrase, or recovery text that does not open: damaged, made for another user or generation, or wrong. */
export class CryptoError extends Error {
  constructor() {
    super('The key or the data is not valid');
  }
}

type Bytes = Uint8Array<ArrayBuffer>;

const BLOB_VERSION = 2;
/** Share blobs keep the first format, `0x01 | nonce | ciphertext and tag`: their key never changes generation. */
const SHARE_VERSION = 1;
const NONCE_BYTES = 12;
const KEY_BYTES = 32;

const utf8 = (text: string): Bytes => new TextEncoder().encode(text);

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** WebCrypto reports a failed check by rejecting. Callers see one error type for all of them. */
async function checked<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch {
    throw new CryptoError();
  }
}

const aesKey = (raw: Uint8Array) =>
  checked(crypto.subtle.importKey('raw', raw as Bytes, 'AES-GCM', false, ['encrypt', 'decrypt']));

/** `header | nonce | ciphertext and tag`. */
async function seal(key: CryptoKey, header: Uint8Array, aad: string, plaintext: Uint8Array): Promise<Bytes> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: utf8(aad) },
    key,
    plaintext as Bytes,
  );
  return concat(header, nonce, new Uint8Array(sealed));
}

async function open(key: CryptoKey, header: Uint8Array, aad: string, blob: Uint8Array): Promise<Bytes> {
  if (blob.length < header.length || header.some((byte, i) => blob[i] !== byte)) throw new CryptoError();
  const nonce = blob.slice(header.length, header.length + NONCE_BYTES);
  const sealed = blob.slice(header.length + NONCE_BYTES);
  return new Uint8Array(
    await checked(crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(aad) }, key, sealed)),
  );
}

/** `0x02 | generation as u32 big-endian`, the header of every sync blob. Refuses a generation outside a u32 above 0. */
function header(generation: number): Bytes {
  if (!Number.isInteger(generation) || generation < 1 || generation > 0xffff_ffff) throw new CryptoError();
  const out = new Uint8Array(5);
  out[0] = BLOB_VERSION;
  new DataView(out.buffer).setUint32(1, generation);
  return out;
}

async function hkdf(secret: Uint8Array, info: string): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret as Bytes, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(info) };
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, KEY_BYTES * 8));
}

/** 32 random bytes: an account key or a recovery key. */
export function randomKey(): Bytes {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

// Crockford base32 leaves out I, L, O, and U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 256 bits in 5-bit characters: 51 full ones and one that carries the last bit. */
const RECOVERY_CHARS = 52;

/** The recovery key as the user writes it down: 13 groups of 4 characters. */
export function encodeRecoveryKey(key: Uint8Array): string {
  let bits = 0n;
  for (const byte of key) bits = (bits << 8n) | BigInt(byte);
  bits <<= BigInt(RECOVERY_CHARS * 5 - KEY_BYTES * 8);
  let text = '';
  for (let i = RECOVERY_CHARS - 1; i >= 0; i--) text += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return text.match(/.{4}/g)!.join('-');
}

/** Reads a typed recovery key. Case, hyphens, and spaces do not matter, and O, I, and L read as 0, 1, and 1. */
export function decodeRecoveryKey(text: string): Bytes {
  const typed = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (typed.length !== RECOVERY_CHARS) throw new CryptoError();
  let bits = 0n;
  for (const char of typed) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new CryptoError();
    bits = (bits << 5n) | BigInt(value);
  }
  const padding = BigInt(RECOVERY_CHARS * 5 - KEY_BYTES * 8);
  if (bits & ((1n << padding) - 1n)) throw new CryptoError();
  bits >>= padding;
  const key = new Uint8Array(KEY_BYTES);
  for (let i = KEY_BYTES - 1; i >= 0; i--) {
    key[i] = Number(bits & 255n);
    bits >>= 8n;
  }
  return key;
}

/** The account key's subkey that seals ops and snapshots, bound to the key's generation. */
export interface DataKey {
  readonly key: CryptoKey;
  readonly generation: number;
}

/** Derives the data key of account key `accountKey` at `generation`, imported once per session. */
export async function importAccountKey(accountKey: Uint8Array, generation: number): Promise<DataKey> {
  header(generation);
  return { key: await aesKey(await hkdf(accountKey, 'savetab-data-v2')), generation };
}

/** What a device shows the server to prove it holds the account key of `generation`. The server stores only its SHA-256. */
export async function keyProof(accountKey: Uint8Array, generation: number): Promise<Bytes> {
  header(generation);
  return hkdf(accountKey, `savetab-auth-v2|${generation}`);
}

const opAad = (userId: string, generation: number, opId: string) => `savetab-op-v2|${userId}|${generation}|${opId}`;

export function sealOp(key: DataKey, userId: string, op: Op): Promise<Bytes> {
  return seal(key.key, header(key.generation), opAad(userId, key.generation, op.opId), utf8(JSON.stringify(op)));
}

/** Opens a pulled op. `opId` is the id the server lists the blob under, which the blob must have been sealed for. */
export async function openOp(key: DataKey, userId: string, opId: string, blob: Uint8Array): Promise<Op> {
  const plaintext = await open(key.key, header(key.generation), opAad(userId, key.generation, opId), blob);
  return JSON.parse(new TextDecoder().decode(plaintext)) as Op;
}

const snapshotAad = (userId: string, generation: number, seq: number) =>
  `savetab-snapshot-v2|${userId}|${generation}|${seq}`;

/** Seals every record a device holds as the snapshot of the log up to `seq`. */
export function sealSnapshot(key: DataKey, userId: string, seq: number, records: ItemRecord[]): Promise<Bytes> {
  return seal(key.key, header(key.generation), snapshotAad(userId, key.generation, seq), utf8(JSON.stringify(records)));
}

/** Opens a snapshot. `seq` is the one the server lists the blob under, which the blob must have been sealed for. */
export async function openSnapshot(key: DataKey, userId: string, seq: number, blob: Uint8Array): Promise<ItemRecord[]> {
  const plaintext = await open(key.key, header(key.generation), snapshotAad(userId, key.generation, seq), blob);
  return JSON.parse(new TextDecoder().decode(plaintext)) as ItemRecord[];
}

type WrapKind = 'passphrase' | 'recovery';

const wrapAad = (userId: string, generation: number, kind: WrapKind) =>
  `savetab-wrap-v2|${userId}|${generation}|${kind}`;

const recoveryKek = async (recoveryKey: Uint8Array) => aesKey(await hkdf(recoveryKey, 'savetab-kek-recovery-v2'));

/** The account key as the server stores it, readable with the recovery key. */
export async function wrapWithRecoveryKey(
  recoveryKey: Uint8Array,
  userId: string,
  generation: number,
  accountKey: Uint8Array,
): Promise<Bytes> {
  return seal(await recoveryKek(recoveryKey), header(generation), wrapAad(userId, generation, 'recovery'), accountKey);
}

export async function unwrapWithRecoveryKey(
  recoveryKey: Uint8Array,
  userId: string,
  generation: number,
  blob: Uint8Array,
): Promise<Bytes> {
  return open(await recoveryKek(recoveryKey), header(generation), wrapAad(userId, generation, 'recovery'), blob);
}

/** The Argon2id settings of a passphrase wrap, stored beside it. */
export interface PassphraseKdf {
  alg: 'argon2id';
  t: number;
  /** KiB */
  m: number;
  p: number;
  salt: Uint8Array;
}

export interface PassphraseWrap {
  kdf: PassphraseKdf;
  data: Uint8Array;
}

/** RFC 9106's second recommended setting. Unwrapping refuses any other, so a server cannot weaken or inflate the work. */
const ARGON2 = { t: 3, m: 65536, p: 4 } as const;
const SALT_BYTES = 16;
const PASSPHRASE_MIN = 12;
const PASSPHRASE_MAX = 1024;

async function passphraseKek(passphrase: string, kdf: PassphraseKdf): Promise<CryptoKey> {
  const sameSettings = kdf.alg === 'argon2id' && kdf.t === ARGON2.t && kdf.m === ARGON2.m && kdf.p === ARGON2.p;
  if (!sameSettings || kdf.salt.length !== SALT_BYTES) throw new CryptoError();
  // Characters are counted as code points.
  const normalized = passphrase.normalize('NFKC');
  const length = [...normalized].length;
  if (length < PASSPHRASE_MIN || length > PASSPHRASE_MAX) throw new CryptoError();
  const kek = await argon2id({
    password: utf8(normalized),
    salt: kdf.salt,
    iterations: kdf.t,
    memorySize: kdf.m,
    parallelism: kdf.p,
    hashLength: KEY_BYTES,
    outputType: 'binary',
  });
  return aesKey(kek);
}

/** The account key as the server stores it, readable with the passphrase. Runs Argon2id at 64 MiB: call it from a page, not the background. */
export async function wrapWithPassphrase(
  passphrase: string,
  userId: string,
  generation: number,
  accountKey: Uint8Array,
): Promise<PassphraseWrap> {
  const kdf: PassphraseKdf = { alg: 'argon2id', ...ARGON2, salt: crypto.getRandomValues(new Uint8Array(SALT_BYTES)) };
  const data = await seal(
    await passphraseKek(passphrase, kdf),
    header(generation),
    wrapAad(userId, generation, 'passphrase'),
    accountKey,
  );
  return { kdf, data };
}

export async function unwrapWithPassphrase(
  passphrase: string,
  userId: string,
  generation: number,
  wrap: PassphraseWrap,
): Promise<Bytes> {
  return open(
    await passphraseKek(passphrase, wrap.kdf),
    header(generation),
    wrapAad(userId, generation, 'passphrase'),
    wrap.data,
  );
}

const SHARE_AAD = 'savetab-share-v1';
const SHARE_HEADER = Uint8Array.of(SHARE_VERSION);

/** Seals a shared page under the key made for it, which travels in the share URL's fragment. */
export async function sealShare(shareKey: Uint8Array, content: ShareContent): Promise<Bytes> {
  return seal(await aesKey(shareKey), SHARE_HEADER, SHARE_AAD, utf8(JSON.stringify(content)));
}

export async function openShare(shareKey: Uint8Array, blob: Uint8Array): Promise<ShareContent> {
  return JSON.parse(
    new TextDecoder().decode(await open(await aesKey(shareKey), SHARE_HEADER, SHARE_AAD, blob)),
  ) as ShareContent;
}
