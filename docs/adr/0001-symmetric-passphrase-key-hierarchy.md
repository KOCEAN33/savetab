# Sync keys are symmetric: one account key wrapped by a passphrase and a recovery key

savetab's sync is end-to-end encrypted against a server that is untrusted for confidentiality. Stored ciphertext must survive harvest-now-decrypt-later by a quantum attacker, and a device has to join without another device at hand. So one random account key protects everything, the server stores it only wrapped under a sync passphrase and under a recovery key, and every data path uses symmetric primitives: AES-256-GCM, HKDF-SHA-256, SHA-256, and Argon2id, all with 256-bit keys. Formats and endpoints: `docs/plans/onetab-parity.md` P4.

## Decision

- A device joins by the passphrase or the recovery key, then proves to the server that it holds the account key. Only a device that proved the user's current key generation may push, pull, upload a snapshot, share, change a wrap, reset, or revoke another device.
- Device pairing is removed. Its ECDH P-256 exchange is classical public-key cryptography: a recording of a pairing that the server relayed would let a quantum attacker recover the account key and open every stored op. The passphrase gives a device the same way in with no key exchange.
- Any future feature that needs a key exchange, such as sharing a list with another user or pairing, uses hybrid X25519 + ML-KEM-768, never a classical exchange alone.
- "Reset encryption" moves the account to a new random key and generation. It answers a leaked passphrase, recovery key, or device key, and every other device joins again.

## Owner decisions on gaps

- Reset snapshot seq: the client seals the reset snapshot for `seq` = its cursor + 1, and the server takes it only when that equals `next_seq`, else 409 with nothing changed. The client pulls again and retries, 3 tries in all. Rejected: the server picking the seq, since the snapshot's AAD binds the seq and the server cannot seal.
- Generation re-check: a push, a snapshot upload, and a reset read the user's generation again under the user's row lock, so another device's request authorized just before a reset cannot write after it.
- Passphrase length: 12 to 1024 code points after NFKC, with no other rule, and `PassphraseLengthError` carries the counted length.- Argon2id parameters: the wrap stores `t`, `m`, `p`, and the salt, but unwrapping takes only t=3, m=65536 KiB, p=4, RFC 9106's second recommended setting. A server cannot lower the work to speed a guess or raise it to stall a device.
- Key proof: HKDF of the account key with info `savetab-auth-v2|<generation>`. The server stores only its SHA-256, so a database leak gives no proof to replay.
- Argon2id at 64 MiB runs only on the settings screen, through the package entry `@savetab/core/passphrase` that `.oxlintrc.json` keeps out of the background worker. The extension pages' CSP adds `'wasm-unsafe-eval'` for its WebAssembly.

## Consequences

- A forgotten passphrase and a lost recovery key together lose the synced data. The server cannot help.
- A passphrase is as strong as the user picks it. Argon2id slows a guess from a stolen database but does not stop a weak passphrase falling.
- A device that missed a reset stops syncing with status `rejoin` until the user types the new passphrase or recovery key.

Revisit when a feature needs a key exchange between devices or users.
