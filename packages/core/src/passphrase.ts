import { argon2id } from 'hash-wasm';
import { CryptoError, KEY_BYTES, openWrap, sealWrap } from './crypto';

/**
 * The passphrase wrap of the account key (docs/plans/onetab-parity.md P4). Its own package entry,
 * `@savetab/core/passphrase`, keeps hash-wasm out of every bundle that does not import it: Argon2id
 * at 64 MiB runs on the settings screen, never in the background.
 */

/** The bounds of a passphrase, in code points after NFKC. */
export const PASSPHRASE_MIN_LENGTH = 12;
export const PASSPHRASE_MAX_LENGTH = 1024;

/** A passphrase outside the length bounds. `length` is its count in code points after NFKC. */
export class PassphraseLengthError extends Error {
  constructor(readonly length: number) {
    super(`A passphrase takes ${PASSPHRASE_MIN_LENGTH} to ${PASSPHRASE_MAX_LENGTH} characters`);
  }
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

async function passphraseKek(passphrase: string, kdf: PassphraseKdf): Promise<Uint8Array> {
  const normalized = passphrase.normalize('NFKC');
  // Characters are counted as code points.
  const length = [...normalized].length;
  if (length < PASSPHRASE_MIN_LENGTH || length > PASSPHRASE_MAX_LENGTH) throw new PassphraseLengthError(length);
  const sameSettings = kdf.alg === 'argon2id' && kdf.t === ARGON2.t && kdf.m === ARGON2.m && kdf.p === ARGON2.p;
  if (!sameSettings || kdf.salt.length !== SALT_BYTES) throw new CryptoError();
  return argon2id({
    password: new TextEncoder().encode(normalized),
    salt: kdf.salt,
    iterations: kdf.t,
    memorySize: kdf.m,
    parallelism: kdf.p,
    hashLength: KEY_BYTES,
    outputType: 'binary',
  });
}

/** The account key as the server stores it, readable with the passphrase. Runs Argon2id at 64 MiB: call it from a page, not the background. */
export async function wrapWithPassphrase(
  passphrase: string,
  userId: string,
  generation: number,
  accountKey: Uint8Array,
): Promise<PassphraseWrap> {
  const kdf: PassphraseKdf = { alg: 'argon2id', ...ARGON2, salt: crypto.getRandomValues(new Uint8Array(SALT_BYTES)) };
  return {
    kdf,
    data: await sealWrap(await passphraseKek(passphrase, kdf), 'passphrase', userId, generation, accountKey),
  };
}

export async function unwrapWithPassphrase(
  passphrase: string,
  userId: string,
  generation: number,
  wrap: PassphraseWrap,
): Promise<Uint8Array<ArrayBuffer>> {
  return openWrap(await passphraseKek(passphrase, wrap.kdf), 'passphrase', userId, generation, wrap.data);
}
