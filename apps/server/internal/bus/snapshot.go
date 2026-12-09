package bus

import (
	"context"

	"github.com/KOCEAN33/savetab/apps/server/internal/db"
	"github.com/KOCEAN33/savetab/apps/server/internal/platform/errs"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Snapshot is the encrypted state of a user's records after every op up to Seq.
type Snapshot struct {
	Seq        int64
	Ciphertext []byte
}

// PutSnapshot replaces the caller's user's snapshot and deletes the ops it covers. A caller
// whose generation is no longer the user's, or a snapshot sealed under another generation,
// gives a KeyGeneration error, a snapshot that is not a sync blob or a seq at or above the
// log's next seq is Invalid, and one at or below the stored snapshot's seq is a Conflict.
func (b *Bus) PutSnapshot(ctx context.Context, c Caller, snap Snapshot) error {
	userID := c.UserID
	return b.store.InTx(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		// The same row lock a push takes, so no op lands at or below snap.Seq after the check.
		user, err := q.LockAccountKey(ctx, userID)
		if err != nil {
			return err
		}
		if err := c.requireGeneration("put snapshot", user.KeyGeneration); err != nil {
			return err
		}
		if err := requireBlobGeneration("put snapshot", snap.Ciphertext, *user.KeyGeneration); err != nil {
			return err
		}
		if snap.Seq >= user.NextSeq {
			return errs.New(errs.Invalid, "put snapshot", "the snapshot seq is above the log's last seq")
		}
		stored, err := q.UpsertSnapshot(ctx, db.UpsertSnapshotParams{UserID: userID, Seq: snap.Seq, Ciphertext: snap.Ciphertext})
		if err != nil {
			return err
		}
		if stored == 0 {
			return errs.New(errs.Conflict, "put snapshot", "the user has a snapshot at this seq or a higher one")
		}
		return q.DeleteOpsThrough(ctx, db.DeleteOpsThroughParams{UserID: userID, Seq: snap.Seq})
	})
}

func (b *Bus) Snapshot(ctx context.Context, userID uuid.UUID) (Snapshot, error) {
	row, err := b.store.Queries().Snapshot(ctx, userID)
	return Snapshot(row), err
}
