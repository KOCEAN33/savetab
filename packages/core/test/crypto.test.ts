import { describe, expect, it } from 'vitest';
import {
  CryptoError,
  decodeRecoveryKey,
  encodeRecoveryKey,
  importAccountKey,
  keyProof,
  openOp,
  openSnapshot,
  randomKey,
  sealOp,
  sealSnapshot,
  unwrapWithRecoveryKey,
  wrapWithRecoveryKey,
  type ItemRecord,
  type Op,
} from '../src';
import { PassphraseLengthError, unwrapWithPassphrase, wrapWithPassphrase, type PassphraseKdf } from '../src/passphrase';

// The expected blobs, keys, and proof below come from the formats in docs/plans/onetab-parity.md P4,
// computed with Node's crypto module (OpenSSL's HKDF, AES-GCM, and Argon2id), not with this code.
// That Argon2id reproduces the RFC 9106 section 5.3 vector. hash-wasm takes no associated data,
// so that vector cannot run here; PASSPHRASE_WRAP carries an Argon2id output of the same OpenSSL code.

const hex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const seq = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => start + i);

const USER = '0190a000-0000-7000-8000-000000000001';
const OTHER_USER = '0190a000-0000-7000-8000-000000000002';
const ACCOUNT_KEY = seq(0x00, 32);
const RECOVERY_KEY = seq(0x40, 32);
/** 0x00000102 big-endian, so a little-endian header would not match. */
const GENERATION = 258;
/** NFKC turns the full-width letters and the circled digit into 'Savetab passphrase 1', the text the vector was made from. */
const PASSPHRASE = 'Ｓａｖｅｔａｂ passphrase ①';
const KDF: PassphraseKdf = { alg: 'argon2id', t: 3, m: 65536, p: 4, salt: seq(0x10, 16) };
/** Argon2id at 64 MiB runs for a while in WebAssembly. */
const SLOW = 60_000;

const OP: Op = {
  v: 1,
  opId: '0190a000-0000-7000-8000-0000000000aa',
  itemId: '0190a000-0000-7000-8000-0000000000bb',
  kind: 'tab',
  hlc: '1750000000000-0-dev',
  fields: { title: 'Exämple' },
};
const RECORDS: ItemRecord[] = [
  { id: OP.itemId, kind: 'tab', title: 'Exämple', clocks: { title: OP.hlc } },
  { id: 'settings', kind: 'settings', urlDisplay: 'full', clocks: { urlDisplay: '1750000000001-0-dev' } },
];
// Each blob: 0x02, the generation, the nonce a0..ab (b0.., c0.., d0..), then ciphertext and tag.
const OP_BLOB = hex(
  '0200000102a0a1a2a3a4a5a6a7a8a9aaab3aee96bda22cef6f302303307ab73e966ffee396128c7499f15683457e920cdc44c77b612c20f9bb8e84d015486a65f850240de695e3372fceb51870140894a65ae8c337102a8614ddef7f55c73b3159c94116689af2201827c5ea014b38198a2f4aef469ef5a6ff6c8a54cbb81a7652e698b4034c09fcc115527d4fb2e6dc58a9f32f30eca8e4661bd93ddd7a893c590a1879373bd7f231d68d6d8096beb768f03523fcc8fb1d306426901d5208f00df0eb0426767edc1521205fd2',
);
const SNAPSHOT_BLOB = hex(
  '0200000102d0d1d2d3d4d5d6d7d8d9dadb22fad474ad7b87934c48f23e070d2cf3eb2be90cad94256342aa02407861b06ec99f3c774b5bcb7552a6d28d69b811b1e8df5e86b79404e2760618e85e26eb2042c9486d6d22eee72949164ccd1363c68768dee90584ea077d6e7b5a301f1ae376a69a03af3e8a10b4d48a7222c4af4e04813a4b4b04aacfee9bbc719a325f2c6f7d1f297fae053876bb105f8a044711c1a25d555ae24368a584f70697dbb7a8d0f9458aff4184968513cf8ec205c719f03d7fbfb776c3625e8ba5dcc4b2e12507298f3ad8fe16d93bc9458239dd7ab62dce64beab19d0182305e3c937672a45eb363ec779c96d4f3c8ddf5216d7',
);
const PASSPHRASE_WRAP = hex(
  '0200000102b0b1b2b3b4b5b6b7b8b9babb7713570e6b0d4a1c8d61fb8b740cef00aeadc7b18dfbdb8eb290e8ff6124bfc1afba2353944fa42747fa181b9c73c25a',
);
const RECOVERY_WRAP = hex(
  '0200000102c0c1c2c3c4c5c6c7c8c9cacb7ac940607e3341f08aa90d6c9b8e7d9aea798c82e8fe339d1ef225de55e5f167b53c881048bf7f308c36f55bb4d1ef7b',
);
/** The account key wrapped under 'Savetab passphrase 1' with Argon2id at t=1, m=1024, p=1. */
const WEAK_WRAP = hex(
  '0200000102e0e1e2e3e4e5e6e7e8e9eaebb5e7dfebe1a71088b4114b5a0fd001bbc5187663f6b08a06a4dc6132331168a8e55964cc21aab3c321ca2439a0afc71f',
);
const PROOF = '9b733c71b5b6cf138153ac28979be2c0a005a10ca071b7e219ba9608b400126b';
const RECOVERY_TEXT = '810M-4GT4-8N34-EJ29-995M-RKAE-9X85-2MJK-AHAN-CNTR-B5D5-PQ2X-BSFG';

/** Every way a blob can be damaged that the format must catch. */
function damaged(blob: Uint8Array): Record<string, Uint8Array> {
  const flip = (at: number) => blob.map((b, i) => (i === at ? b ^ 1 : b));
  return {
    'another version byte': flip(0),
    'another generation': flip(4),
    'a changed nonce': flip(5),
    'a changed ciphertext': flip(17),
    'a changed tag': flip(blob.length - 1),
    'a cut blob': blob.slice(0, blob.length - 1),
    'no ciphertext': blob.slice(0, 17),
    nothing: new Uint8Array(),
  };
}

describe('account key', () => {
  it('derives the key proof of a generation', async () => {
    expect(toHex(await keyProof(ACCOUNT_KEY, GENERATION))).toBe(PROOF);
    expect(toHex(await keyProof(ACCOUNT_KEY, GENERATION + 1))).not.toBe(PROOF);
  });

  it('rejects a generation that is not a u32 above 0', async () => {
    for (const generation of [0, -1, 1.5, 2 ** 32, Number.NaN]) {
      await expect(importAccountKey(ACCOUNT_KEY, generation)).rejects.toThrow(CryptoError);
      await expect(keyProof(ACCOUNT_KEY, generation)).rejects.toThrow(CryptoError);
    }
  });
});

describe('op blob', () => {
  it('opens a blob made by another implementation', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    expect(await openOp(key, USER, OP.opId, OP_BLOB)).toEqual(OP);
  });

  it('seals an op into version, generation, nonce, ciphertext, and tag that open again', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    const blob = await sealOp(key, USER, OP);
    const plaintext = new TextEncoder().encode(JSON.stringify(OP)).length;
    expect(toHex(blob.slice(0, 5))).toBe('0200000102');
    expect(blob.length).toBe(1 + 4 + 12 + plaintext + 16);
    expect(await openOp(key, USER, OP.opId, blob)).toEqual(OP);
  });

  it('uses a new nonce for every seal', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    const nonces = new Set<string>();
    for (let i = 0; i < 20; i++) nonces.add(toHex((await sealOp(key, USER, OP)).slice(5, 17)));
    expect(nonces.size).toBe(20);
  });

  it('rejects a damaged blob', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    for (const blob of Object.values(damaged(OP_BLOB))) {
      await expect(openOp(key, USER, OP.opId, blob)).rejects.toThrow(CryptoError);
    }
  });

  it('rejects a blob of another generation, user, op id, or account key', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    await expect(openOp(await importAccountKey(ACCOUNT_KEY, GENERATION + 1), USER, OP.opId, OP_BLOB)).rejects.toThrow(
      CryptoError,
    );
    await expect(openOp(key, OTHER_USER, OP.opId, OP_BLOB)).rejects.toThrow(CryptoError);
    await expect(openOp(key, USER, OP.itemId, OP_BLOB)).rejects.toThrow(CryptoError);
    await expect(openOp(await importAccountKey(seq(0x01, 32), GENERATION), USER, OP.opId, OP_BLOB)).rejects.toThrow(
      CryptoError,
    );
  });

  it('rejects a blob whose header names the key generation but was sealed under another', async () => {
    const older = await sealOp(await importAccountKey(ACCOUNT_KEY, GENERATION - 1), USER, OP);
    const relabeled = Uint8Array.from(older);
    relabeled.set(OP_BLOB.slice(1, 5), 1);
    await expect(openOp(await importAccountKey(ACCOUNT_KEY, GENERATION), USER, OP.opId, relabeled)).rejects.toThrow(
      CryptoError,
    );
  });
});

describe('snapshot blob', () => {
  it('opens a blob made by another implementation', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    expect(await openSnapshot(key, USER, 5000, SNAPSHOT_BLOB)).toEqual(RECORDS);
  });

  it('seals the records into a blob that opens again', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    const blob = await sealSnapshot(key, USER, 5000, RECORDS);
    expect(toHex(blob.slice(0, 5))).toBe('0200000102');
    expect(await openSnapshot(key, USER, 5000, blob)).toEqual(RECORDS);
  });

  it('rejects a damaged blob', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    for (const blob of Object.values(damaged(SNAPSHOT_BLOB))) {
      await expect(openSnapshot(key, USER, 5000, blob)).rejects.toThrow(CryptoError);
    }
  });

  it('rejects a blob of another generation, seq, user, or account key', async () => {
    const key = await importAccountKey(ACCOUNT_KEY, GENERATION);
    await expect(
      openSnapshot(await importAccountKey(ACCOUNT_KEY, GENERATION + 1), USER, 5000, SNAPSHOT_BLOB),
    ).rejects.toThrow(CryptoError);
    await expect(openSnapshot(key, USER, 5001, SNAPSHOT_BLOB)).rejects.toThrow(CryptoError);
    await expect(openSnapshot(key, OTHER_USER, 5000, SNAPSHOT_BLOB)).rejects.toThrow(CryptoError);
    await expect(
      openSnapshot(await importAccountKey(seq(0x01, 32), GENERATION), USER, 5000, SNAPSHOT_BLOB),
    ).rejects.toThrow(CryptoError);
  });
});

describe('recovery key', () => {
  it('shows 32 bytes as Crockford base32 in groups of 4', () => {
    expect(encodeRecoveryKey(RECOVERY_KEY)).toBe(RECOVERY_TEXT);
    expect(encodeRecoveryKey(new Uint8Array(32))).toBe(Array(13).fill('0000').join('-'));
    expect(encodeRecoveryKey(new Uint8Array(32).fill(0xff))).toBe(`${Array(12).fill('ZZZZ').join('-')}-ZZZG`);
  });

  it('reads back what it shows', () => {
    expect(decodeRecoveryKey(RECOVERY_TEXT)).toEqual(RECOVERY_KEY);
    expect(decodeRecoveryKey(`${Array(12).fill('ZZZZ').join('-')}-ZZZG`)).toEqual(new Uint8Array(32).fill(0xff));
  });

  it('reads a key typed in lower case, without hyphens, with spaces, or with look-alike letters', () => {
    expect(decodeRecoveryKey(RECOVERY_TEXT.toLowerCase())).toEqual(RECOVERY_KEY);
    expect(decodeRecoveryKey(RECOVERY_TEXT.replaceAll('-', ''))).toEqual(RECOVERY_KEY);
    expect(decodeRecoveryKey(`  ${RECOVERY_TEXT.replaceAll('-', ' ')}\n`)).toEqual(RECOVERY_KEY);
    // Crockford reads O as 0 and I or L as 1.
    expect(decodeRecoveryKey(RECOVERY_TEXT.replace('810M', '8IOM'))).toEqual(RECOVERY_KEY);
    expect(decodeRecoveryKey(RECOVERY_TEXT.replace('810M', '8lom'))).toEqual(RECOVERY_KEY);
  });

  it('rejects text that is not a recovery key', () => {
    const bad = {
      'one character short': RECOVERY_TEXT.slice(0, -1),
      'one character long': `${RECOVERY_TEXT}0`,
      'a letter outside the alphabet': RECOVERY_TEXT.replace('810M', '81UM'),
      // The last character carries one bit of the key, so only 0 and G can end one.
      'bits past the 256th': RECOVERY_TEXT.replace(/G$/, 'Z'),
      'empty text': '',
    };
    for (const text of Object.values(bad)) expect(() => decodeRecoveryKey(text)).toThrow(CryptoError);
  });
});

describe('recovery wrap', () => {
  it('unwraps a blob made by another implementation', async () => {
    expect(await unwrapWithRecoveryKey(RECOVERY_KEY, USER, GENERATION, RECOVERY_WRAP)).toEqual(ACCOUNT_KEY);
  });

  it('wraps into a blob that unwraps again', async () => {
    const blob = await wrapWithRecoveryKey(RECOVERY_KEY, USER, GENERATION, ACCOUNT_KEY);
    expect(toHex(blob.slice(0, 5))).toBe('0200000102');
    expect(blob.length).toBe(1 + 4 + 12 + 32 + 16);
    expect(await unwrapWithRecoveryKey(RECOVERY_KEY, USER, GENERATION, blob)).toEqual(ACCOUNT_KEY);
  });

  it('rejects a damaged blob, another recovery key, user, or generation, and the passphrase wrap', async () => {
    for (const blob of Object.values(damaged(RECOVERY_WRAP))) {
      await expect(unwrapWithRecoveryKey(RECOVERY_KEY, USER, GENERATION, blob)).rejects.toThrow(CryptoError);
    }
    await expect(unwrapWithRecoveryKey(seq(0x41, 32), USER, GENERATION, RECOVERY_WRAP)).rejects.toThrow(CryptoError);
    await expect(unwrapWithRecoveryKey(RECOVERY_KEY, OTHER_USER, GENERATION, RECOVERY_WRAP)).rejects.toThrow(
      CryptoError,
    );
    await expect(unwrapWithRecoveryKey(RECOVERY_KEY, USER, GENERATION + 1, RECOVERY_WRAP)).rejects.toThrow(CryptoError);
    await expect(unwrapWithRecoveryKey(RECOVERY_KEY, USER, GENERATION, PASSPHRASE_WRAP)).rejects.toThrow(CryptoError);
  });
});

describe('passphrase wrap', () => {
  it(
    'unwraps a blob made by another implementation, from the NFKC form of the passphrase',
    { timeout: SLOW },
    async () => {
      expect(await unwrapWithPassphrase(PASSPHRASE, USER, GENERATION, { kdf: KDF, data: PASSPHRASE_WRAP })).toEqual(
        ACCOUNT_KEY,
      );
      expect(
        await unwrapWithPassphrase('Savetab passphrase 1', USER, GENERATION, { kdf: KDF, data: PASSPHRASE_WRAP }),
      ).toEqual(ACCOUNT_KEY);
    },
  );

  it(
    'wraps with RFC 9106 second recommended parameters and a fresh salt into a blob that unwraps again',
    { timeout: SLOW },
    async () => {
      const wrap = await wrapWithPassphrase(PASSPHRASE, USER, GENERATION, ACCOUNT_KEY);
      expect({ ...wrap.kdf, salt: wrap.kdf.salt.length }).toEqual({ alg: 'argon2id', t: 3, m: 65536, p: 4, salt: 16 });
      expect(toHex(wrap.kdf.salt)).not.toBe(toHex(KDF.salt));
      expect(toHex(wrap.data.slice(0, 5))).toBe('0200000102');
      expect(wrap.data.length).toBe(1 + 4 + 12 + 32 + 16);
      expect(await unwrapWithPassphrase(PASSPHRASE, USER, GENERATION, wrap)).toEqual(ACCOUNT_KEY);
    },
  );

  it('rejects a wrong passphrase, another user or generation, and the recovery wrap', { timeout: SLOW }, async () => {
    const wrap = { kdf: KDF, data: PASSPHRASE_WRAP };
    await expect(unwrapWithPassphrase('Savetab passphrase 2', USER, GENERATION, wrap)).rejects.toThrow(CryptoError);
    await expect(unwrapWithPassphrase(PASSPHRASE, OTHER_USER, GENERATION, wrap)).rejects.toThrow(CryptoError);
    await expect(unwrapWithPassphrase(PASSPHRASE, USER, GENERATION + 1, wrap)).rejects.toThrow(CryptoError);
    await expect(unwrapWithPassphrase(PASSPHRASE, USER, GENERATION, { kdf: KDF, data: RECOVERY_WRAP })).rejects.toThrow(
      CryptoError,
    );
  });

  it('refuses a wrap whose KDF settings are not the ones it wraps with, even when they would open it', async () => {
    const kdf: PassphraseKdf = { ...KDF, t: 1, m: 1024, p: 1 };
    await expect(unwrapWithPassphrase(PASSPHRASE, USER, GENERATION, { kdf, data: WEAK_WRAP })).rejects.toThrow(
      CryptoError,
    );
    const shortSalt = { ...KDF, salt: KDF.salt.slice(0, 8) };
    await expect(
      unwrapWithPassphrase(PASSPHRASE, USER, GENERATION, { kdf: shortSalt, data: PASSPHRASE_WRAP }),
    ).rejects.toThrow(CryptoError);
  });

  it('takes 12 to 1024 code points after NFKC and refuses others with PassphraseLengthError', { timeout: SLOW }, async () => {
    await expect(wrapWithPassphrase('a'.repeat(11), USER, GENERATION, ACCOUNT_KEY)).rejects.toThrow(
      PassphraseLengthError,
    );
    await expect(wrapWithPassphrase('a'.repeat(1025), USER, GENERATION, ACCOUNT_KEY)).rejects.toThrow(
      PassphraseLengthError,
    );
    await expect(
      unwrapWithPassphrase('a'.repeat(11), USER, GENERATION, { kdf: KDF, data: PASSPHRASE_WRAP }),
    ).rejects.toThrow(PassphraseLengthError);
    // 11 emoji are 22 UTF-16 code units but 11 code points.
    await expect(wrapWithPassphrase('😀'.repeat(11), USER, GENERATION, ACCOUNT_KEY)).rejects.toThrow(
      PassphraseLengthError,
    );
    // U+FB03 is one character that NFKC turns into 'ffi', so 10 typed characters count as 12.
    const shortTyped = 'abcdefghi\u{FB03}';
    expect(
      await unwrapWithPassphrase(
        shortTyped,
        USER,
        GENERATION,
        await wrapWithPassphrase(shortTyped, USER, GENERATION, ACCOUNT_KEY),
      ),
    ).toEqual(ACCOUNT_KEY);
    const longest = 'a'.repeat(1024);
    expect(
      await unwrapWithPassphrase(
        longest,
        USER,
        GENERATION,
        await wrapWithPassphrase(longest, USER, GENERATION, ACCOUNT_KEY),
      ),
    ).toEqual(ACCOUNT_KEY);
  });
});

describe('randomKey', () => {
  it('makes 32 bytes that differ each time', () => {
    const [a, b] = [randomKey(), randomKey()];
    expect(a.length).toBe(32);
    expect(toHex(a)).not.toBe(toHex(b));
  });
});
