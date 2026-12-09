# Passphrase key hierarchy

The sync account's keys move from "recovery key or pairing" to "sync passphrase or recovery key". Pairing goes. Every data path uses symmetric primitives only, so stored data stays safe against a quantum attacker. The server holds each device to proof that it has the account key before it lets the device change the account.

The owner chose this shape and asked for the best architecture over the smallest diff. Existing docs and code do not bind it: where `docs/plans/onetab-parity.md` P4 disagrees, this plan wins, and step 6 rewrites P4.

## Threat model

- The server, its database, and its backups are untrusted for confidentiality and trusted for availability.
- The OIDC issuer (Zitadel) authenticates and sees the login password. It never sees the sync passphrase.
- Quantum: data at rest must resist harvest-now-decrypt-later. A data path uses only AES-256-GCM, HKDF-SHA-256, SHA-256, and Argon2id with 256-bit keys. A later feature that needs a public-key step, such as sharing with another user, uses hybrid X25519 + ML-KEM-768, never a classical KEM alone.
- A device that holds the account key is trusted. Revoking a device ends its server access. Against a leaked passphrase or key, the user runs "Reset encryption".

## Key hierarchy

- Account key `K`: 32 random bytes. Generation `g`: a u32, 1 for an account's first key, raised by each reset.
- Subkeys of `K` by HKDF-SHA-256 with an empty salt: `dataKey = HKDF(K, "savetab-data-v2")` seals ops and snapshots. `authKey = HKDF(K, "savetab-auth-v2|" + g)` is the key proof.
- Passphrase KEK: `Argon2id(NFKC(passphrase), salt, t=3, m=65536 KiB, p=4, 32 bytes)`, the second recommended setting of RFC 9106. `salt` is 16 random bytes made with each wrap. The passphrase is 12 to 1024 characters after NFKC, with no other rule.
- Recovery KEK: `HKDF(recoveryKey, "savetab-kek-recovery-v2")`. The recovery key is 32 random bytes in the text form `encodeRecoveryKey` makes.
- Wrap: `seal(KEK, "savetab-wrap-v2|" + userId + "|" + g + "|" + kind, K)`, `kind` being `passphrase` or `recovery`.
- Argon2id runs through the `hash-wasm` package, a dependency of `packages/core` at an exact version. It runs on the account page, never in the background worker.
- Share blobs keep their format: a share key is 32 random bytes in the URL fragment, already symmetric.

## Blob format v2

`0x02 | g (4 bytes, big-endian) | nonce (12 bytes) | AES-256-GCM ciphertext and tag`. AADs:

- op: `savetab-op-v2|<userId>|<g>|<opId>`
- snapshot: `savetab-snapshot-v2|<userId>|<g>|<seq>`
- wrap: above

`open` refuses a blob whose version byte or generation differs from the key's with `CryptoError`. Version 1 blobs are not read.

## Server authorization

Every operation in `apps/server/api/openapi.yaml` declares `x-savetab-access`, one of:

- `open`: no token. `GET /v2/authorizations`, the callback, `POST /v2/tokens`, `GET /v2/shares/{id}`, the viewer.
- `signed-in`: a bearer token of a device that is not revoked. `GET /v2/account-key`, `PUT /v2/account-key` (first key only), `POST /v2/devices/current/key-proof`, `GET /v2/devices`, and `DELETE /v2/devices/{id}` when the id is the caller's own device.
- `keyed`: a signed-in device whose `devices.key_generation` equals `users.key_generation`. Every other operation, including `DELETE /v2/devices/{id}` of another device.

`api.Authenticate` reads the extension as it reads `security` and answers a keyed operation from a device at another generation 403 with problem type `/problems/key-generation`. A spec test fails when an operation lacks the extension. `AccessSession` returns the device's and the user's generation into `bus.Caller`.

## API

- `GET /v2/account-key` (`signed-in`): 404 before the first key, else `{ generation, wraps: [{ kind, kdf?, data }] }`. `kdf` is `{ alg: "argon2id", t, m, p, salt }` on the passphrase wrap.
- `PUT /v2/account-key` (`signed-in`): `{ generation: 1, wraps: [passphrase, recovery], proof }`. 409 when the user has a key. Stores the wraps and `SHA-256(proof)`, and marks the caller keyed at 1.
- `POST /v2/devices/current/key-proof` (`signed-in`): `{ generation, proof }`. Marks the caller keyed at `generation` when `SHA-256(proof)` matches the stored hash of the user's current generation, else 403 `/problems/key-proof`.
- `PUT /v2/account-key/wraps/{kind}` (`keyed`): `{ generation, kdf?, data }` replaces one wrap of the current generation. Changes the passphrase or makes a new recovery key.
- `POST /v2/account-key/reset` (`keyed`): `{ generation: g+1, wraps, proof, snapshot: { seq, data } }`. The client pulls to the end of the log and seals the snapshot for `seq` = its cursor + 1, since the snapshot AAD binds the seq. In one transaction: check `seq = next_seq`, delete the user's ops and snapshot, store the new wraps and proof hash, set `users.key_generation`, store the snapshot at `seq` and advance `next_seq` by 1, so its seq is at least 1 and above every device's cursor, and mark the caller keyed at `g+1`. 409, with nothing changed, when `generation` is not the current one plus 1 or `seq` is not `next_seq`; the client pulls again and retries a bounded number of times. Body limit as `PUT /v2/snapshot`.
- `/v2/key`, `/v2/pairings`, and `/v2/pairings/{id}` go.
- The paths stay under `/v2`. No client has logged in to the deployed server, so the break ships as one `feat(server)!` release with no compatibility path. `oasdiff breaking` against `origin/main` fails locally until the push: confirm its output lists only the removals above, then run `OPENAPI_BASE=api/openapi.yaml scripts/check-api.sh`. CI on `main` compares the pushed contract with itself.

## Data model: migration 0005

Starts with the `SET LOCAL lock_timeout` and `statement_timeout` lines `apps/server/README.md` requires.

- `users`: add `key_generation integer` (null before the first key) and `key_proof_hash bytea`.
- `devices`: add `key_generation integer` (null for a device not yet keyed).
- `key_wraps`: drop and create `(user_id uuid REFERENCES users ON DELETE CASCADE, kind text CHECK (kind IN ('passphrase', 'recovery')), kdf jsonb, wrapped_key bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, kind))`.
- `pairings`: drop.
- Delete every row of `ops` and `snapshots`: they are version 1 blobs no build reads. No login has run against the deployed server, so they hold test data only.

## Extension

- `SyncAccount` holds `accountKey` and `keyGeneration` in place of `dataKey`. A stored account without `keyGeneration` is left through `leaveSync` at load, which keeps every list record.
- `sync.ts` `pull`: an op that fails `openOp` with `CryptoError` is skipped, its `seq` appended to `meta` `skippedOps`, and the cursor moves on. `UnsupportedOpError` still stops the cycle. A 403 `/problems/key-generation` sets sync status `rejoin`.
- Account page (`entrypoints/account/App.svelte`, steps in `lib/account.ts`):
  - First device: passphrase twice, then the recovery key once with a "I saved it" confirmation.
  - Another device: passphrase, or "Use recovery key". After a recovery-key join the page offers "Set a new passphrase".
  - Joined device: "Change passphrase", "Make a new recovery key" (shown once), "Reset encryption" (new passphrase, new recovery key, confirmation that other devices must sign in again), devices, sign out.
  - Status `rejoin`: the passphrase prompt.
- Strings go through `t` with keys in `en.json` and `ko.json`. Pairing strings go.

## Steps

Each step ends with its checks green and its own commits through `git-committer`. Nothing is pushed before step 6 ends, since a push to `main` releases.

1. **Core crypto.** Rewrite `packages/core/src/crypto.ts` to the hierarchy and format above. Remove the ECDH pairing functions and the version 1 formats. Check: `packages/core/test/crypto.test.ts` covers an Argon2id vector of RFC 9106 through the passphrase KEK path, round trips of op, snapshot, and both wraps, a wrong passphrase and a wrong recovery key failing with `CryptoError`, and a blob whose generation or AAD differs failing.
2. **Server.** Migration 0005, the access classes, the account-key endpoints, reset, and the removal of key and pairing code (`api/pairings.go`, `bus/pairing.go`, their queries and `dynamic.go` parts, tests). Check: Go tests for every access class (a signed-in device that is not keyed gets 403 on `POST /v2/ops`, `PUT /v2/snapshot`, and `DELETE` of another device), a wrong proof, a second `PUT /v2/account-key`, a reset that leaves only the new snapshot and turns the other devices' keyed calls into 403 `/problems/key-generation`, and the spec test of the extension. `apps/server/scripts/test.sh` passes.
3. **Sync client.** `SyncAccount`, `sync.ts` quarantine and `rejoin`. Check: a unit test where a page holds an op that does not open, and the cursor passes it with its `seq` in `skippedOps`.
4. **Account page.** The flows above. Check: `e2e/account.spec.ts` and `e2e-firefox/account.spec.ts` cover create, join by passphrase, a wrong passphrase, join by recovery key then a new passphrase, a new recovery key, a reset that sends the second profile to `rejoin` and back after its passphrase, and removing a device. `sync.spec.ts` fixtures join by passphrase.
5. **Full gate.** `pnpm test`, `pnpm test:e2e`, `pnpm test:e2e:firefox`, `pnpm check` (with the `OPENAPI_BASE` note above), `pnpm lint`.
6. **Docs and decision record.** Rewrite `docs/plans/onetab-parity.md` P4's encryption, pairing, and table sections to this design. Update `apps/server/README.md`, `docs/candidates.md` (pairing items go), `docs/NEXT.md`, and the vault page `projects/savetab.md#status` through `vault-memory`. Write `docs/adr/0001-symmetric-passphrase-key-hierarchy.md`: the decision, the quantum reasoning, pairing removed, and `Revisit when` a feature needs a key exchange between devices or users. Delete this plan file. Then push `main` once, which releases.

The implementer asks the owner where this plan is silent, and makes no design choice of its own.
