SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '10s';

-- A generation rises by one per reset, which never nears the int range.
ALTER TABLE users
-- The generation of the user's account key, null before the first key.
-- squawk-ignore prefer-bigint-over-int
ADD COLUMN key_generation integer,
-- SHA-256 of the key proof of the current generation. The server never holds the proof.
ADD COLUMN key_proof_hash bytea;

-- The generation of the account key the device has proved, null before it proves one.
-- squawk-ignore prefer-bigint-over-int
ALTER TABLE devices ADD COLUMN key_generation integer;

-- No build reads the version 1 wrap or a pairing, and no client has used the deployed server.
-- squawk-ignore ban-drop-table
DROP TABLE key_wraps;

CREATE TABLE key_wraps (
  user_id uuid REFERENCES users ON DELETE CASCADE,
  kind text CHECK (kind IN ('passphrase', 'recovery')),
  -- The Argon2id parameters of the passphrase wrap. Null on the recovery wrap.
  kdf jsonb,
  -- The account key of the user's current generation, sealed under the kind's key. The server
  -- holds neither key.
  wrapped_key bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);

-- squawk-ignore ban-drop-table
DROP TABLE pairings;

-- Version 1 blobs, which no build reads.
DELETE FROM ops;
DELETE FROM snapshots;
