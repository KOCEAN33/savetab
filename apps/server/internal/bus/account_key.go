package bus

import (
	"context"
	"crypto/sha256"
	"encoding/json"

	"github.com/KOCEAN33/savetab/apps/server/internal/db"
	"github.com/KOCEAN33/savetab/apps/server/internal/platform/errs"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// WrapKind names the key-encryption key a wrap is sealed under.
type WrapKind string

const (
	PassphraseWrap WrapKind = "passphrase"
	RecoveryWrap   WrapKind = "recovery"
)

// Wrap is the account key sealed under the key of its kind. KDF is the JSON of the parameters
// that derive the passphrase wrap's key, which the server stores without reading.
type Wrap struct {
	Kind WrapKind
	KDF  json.RawMessage
	Data []byte
}

// AccountKey is the user's account key generation and its wraps.
type AccountKey struct {
	Generation int32
	Wraps      []Wrap
}

// NewAccountKey is a generation a device made: its wraps, the key proof, and for a reset the
// snapshot sealed under it for the seq SnapshotSeq.
type NewAccountKey struct {
	Generation  int32
	Wraps       []Wrap
	Proof       []byte
	Snapshot    []byte
	SnapshotSeq int64
}

func hashProof(proof []byte) []byte {
	h := sha256.Sum256(proof)
	return h[:]
}

// AccountKey returns the user's account key generation and its wraps. A user with no key gives
// a NotFound error.
func (b *Bus) AccountKey(ctx context.Context, userID uuid.UUID) (AccountKey, error) {
	rows, err := b.store.Queries().AccountKeyWraps(ctx, userID)
	if err != nil {
		return AccountKey{}, err
	}
	if len(rows) == 0 {
		return AccountKey{}, errs.New(errs.NotFound, "read account key", "the user has no account key")
	}
	key := AccountKey{Generation: rows[0].Generation, Wraps: make([]Wrap, len(rows))}
	for i, row := range rows {
		key.Wraps[i] = Wrap{Kind: WrapKind(row.Kind), KDF: row.Kdf, Data: row.WrappedKey}
	}
	return key, nil
}

// PutAccountKey stores the user's first account key and marks the caller keyed at it. A user
// who has a key gives a Conflict error: a second key would cut every other device off.
func (b *Bus) PutAccountKey(ctx context.Context, c Caller, key NewAccountKey) error {
	return b.store.InTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		user, err := q.LockAccountKey(ctx, c.UserID)
		if err != nil {
			return err
		}
		if user.KeyGeneration != nil {
			return errs.New(errs.Conflict, "put account key", "the user has an account key")
		}
		return storeGeneration(ctx, q, c, key)
	})
}

// ProveKey marks the caller keyed at generation when proof is the key proof the user stores for
// it, which is the user's current generation. Any other proof or generation gives a KeyProof
// error.
func (b *Bus) ProveKey(ctx context.Context, c Caller, generation int32, proof []byte) error {
	proved, err := b.store.Queries().ProveDeviceKey(ctx, db.ProveDeviceKeyParams{
		DeviceID: c.DeviceID, Generation: generation, ProofHash: hashProof(proof),
	})
	if err != nil {
		return err
	}
	if proved == 0 {
		return errs.New(errs.KeyProof, "prove key", "the proof is not the user's current key proof")
	}
	return nil
}

// PutWrap replaces one wrap of the user's current generation. A generation that is not the
// current one gives a Conflict error, since its wrap would not open at the current one.
func (b *Bus) PutWrap(ctx context.Context, c Caller, generation int32, wrap Wrap) error {
	return b.store.InTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		user, err := q.LockAccountKey(ctx, c.UserID)
		if err != nil {
			return err
		}
		if user.KeyGeneration == nil || *user.KeyGeneration != generation {
			return errs.New(errs.Conflict, "put wrap", "the generation is not the user's current one")
		}
		return upsertWrap(ctx, q, c.UserID, wrap)
	})
}

// ResetAccountKey replaces the user's account key with the next generation. It deletes the
// user's ops and snapshot, stores key.Snapshot at key.SnapshotSeq, takes that seq from the log,
// and marks the caller keyed at the new generation, so every other device must prove the new
// key. The snapshot's seq is above every seq a device has read, so each device's next pull is
// sent to it. The snapshot is sealed for its seq, so a SnapshotSeq that is not the log's next
// one, like a generation that is not the current one plus 1, gives a Conflict error.
func (b *Bus) ResetAccountKey(ctx context.Context, c Caller, key NewAccountKey) error {
	return b.store.InTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		// The row lock a push and a snapshot take, so none lands between the deletes and the
		// new snapshot.
		user, err := q.LockAccountKey(ctx, c.UserID)
		if err != nil {
			return err
		}
		if user.KeyGeneration == nil || key.Generation != *user.KeyGeneration+1 {
			return errs.New(errs.Conflict, "reset account key", "the generation is not the current one plus 1")
		}
		seq := user.NextSeq
		if key.SnapshotSeq != seq {
			return errs.New(errs.Conflict, "reset account key", "the snapshot's seq is not the log's next one")
		}
		if err := q.DeleteOpsThrough(ctx, db.DeleteOpsThroughParams{UserID: c.UserID, Seq: seq}); err != nil {
			return err
		}
		if err := q.DeleteSnapshot(ctx, c.UserID); err != nil {
			return err
		}
		if _, err := q.UpsertSnapshot(ctx, db.UpsertSnapshotParams{UserID: c.UserID, Seq: seq, Ciphertext: key.Snapshot}); err != nil {
			return err
		}
		if err := q.SetNextSeq(ctx, db.SetNextSeqParams{UserID: c.UserID, NextSeq: seq + 1}); err != nil {
			return err
		}
		return storeGeneration(ctx, q, c, key)
	})
}

// storeGeneration makes key the user's current generation and marks the caller keyed at it.
func storeGeneration(ctx context.Context, q *db.Queries, c Caller, key NewAccountKey) error {
	err := q.SetAccountKey(ctx, db.SetAccountKeyParams{UserID: c.UserID, Generation: key.Generation, ProofHash: hashProof(key.Proof)})
	if err != nil {
		return err
	}
	for _, wrap := range key.Wraps {
		if err := upsertWrap(ctx, q, c.UserID, wrap); err != nil {
			return err
		}
	}
	return q.SetDeviceGeneration(ctx, db.SetDeviceGenerationParams{DeviceID: c.DeviceID, Generation: key.Generation})
}

func upsertWrap(ctx context.Context, q *db.Queries, userID uuid.UUID, wrap Wrap) error {
	return q.UpsertWrap(ctx, db.UpsertWrapParams{UserID: userID, Kind: string(wrap.Kind), Kdf: wrap.KDF, WrappedKey: wrap.Data})
}
