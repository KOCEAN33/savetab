package db_test

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"testing"

	"github.com/KOCEAN33/savetab/apps/server/internal/bus"
	"github.com/KOCEAN33/savetab/apps/server/internal/db"
	"github.com/KOCEAN33/savetab/apps/server/internal/platform/errs"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// keyedUser is a user with account key generation 1 and two devices keyed at it.
type keyedUser struct {
	id   uuid.UUID
	a, b bus.Caller
}

func generation(n int32) *int32 { return &n }

// newAccountKey is generation gen of a key filled with fill. A reset stores its snapshot at seq.
func newAccountKey(gen int32, seq int64, fill byte) bus.NewAccountKey {
	return bus.NewAccountKey{
		SnapshotSeq: seq,
		Generation:  gen,
		Wraps: []bus.Wrap{
			{Kind: bus.PassphraseWrap, KDF: json.RawMessage(`{"alg":"argon2id"}`), Data: []byte{fill}},
			{Kind: bus.RecoveryWrap, Data: []byte{fill}},
		},
		Proof:    []byte{fill},
		Snapshot: []byte{fill},
	}
}

func newKeyedUser(t *testing.T, b *bus.Bus, store *db.Store) keyedUser {
	t.Helper()
	ctx := context.Background()
	q := store.Queries()
	id, err := q.InsertUser(ctx)
	if err != nil {
		t.Fatal(err)
	}
	u := keyedUser{id: id}
	for _, c := range []*bus.Caller{&u.a, &u.b} {
		device, err := q.InsertDevice(ctx, db.InsertDeviceParams{UserID: id, Name: "device"})
		if err != nil {
			t.Fatal(err)
		}
		*c = bus.Caller{DeviceID: device, UserID: id}
	}
	key := newAccountKey(1, 0, 'a')
	if err := b.PutAccountKey(ctx, u.a, key); err != nil {
		t.Fatal(err)
	}
	if err := b.ProveKey(ctx, u.b, 1, key.Proof); err != nil {
		t.Fatal(err)
	}
	for _, c := range []*bus.Caller{&u.a, &u.b} {
		c.DeviceGeneration, c.UserGeneration = generation(1), generation(1)
	}
	return u
}

// push pushes n ops sealed under the caller's generation.
func push(t *testing.T, b *bus.Bus, c bus.Caller, n int) {
	t.Helper()
	ops := make([]bus.NewOp, n)
	for i := range ops {
		ops[i] = bus.NewOp{ID: uuid.New(), Ciphertext: binary.BigEndian.AppendUint32([]byte{2}, uint32(*c.DeviceGeneration))}
	}
	if err := b.PushOps(context.Background(), c, ops); err != nil {
		t.Fatal(err)
	}
}

func countOps(t *testing.T, store *db.Store, userID uuid.UUID) int {
	t.Helper()
	ctx := context.Background()
	var n int
	if err := store.InTx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(*) FROM ops WHERE user_id = $1`, userID).Scan(&n)
	}); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestResetDeletesEveryOpOfTheUserAndNoOtherUsers(t *testing.T) {
	t.Parallel()
	store, _ := openStore(t)
	b := bus.New(store)
	u, other := newKeyedUser(t, b, store), newKeyedUser(t, b, store)
	push(t, b, u.a, 2)
	push(t, b, u.b, 1)
	push(t, b, other.a, 2)

	// The user's 3 ops took seqs 1 to 3.
	if err := b.ResetAccountKey(context.Background(), u.a, newAccountKey(2, 4, 'n')); err != nil {
		t.Fatal(err)
	}
	if n := countOps(t, store, u.id); n != 0 {
		t.Errorf("the user has %d ops after the reset, want 0", n)
	}
	if n := countOps(t, store, other.id); n != 2 {
		t.Errorf("another user has %d ops after the reset, want their 2", n)
	}
}

// A caller keyed at generation 1 when its request was authorized, whose user is reset to
// generation 2 before its transaction runs.
func TestWritesOfACallerAResetOvertookAreRefused(t *testing.T) {
	t.Parallel()
	store, _ := openStore(t)
	b := bus.New(store)
	ctx := context.Background()
	u := newKeyedUser(t, b, store)
	if err := b.ResetAccountKey(ctx, u.a, newAccountKey(2, 1, 'n')); err != nil {
		t.Fatal(err)
	}
	stale := u.b
	if err := b.PushOps(ctx, stale, []bus.NewOp{{ID: uuid.New(), Ciphertext: []byte("late")}}); errs.KindOf(err) != errs.KeyGeneration {
		t.Errorf("stale push: kind %d, want KeyGeneration (%v)", errs.KindOf(err), err)
	}
	if n := countOps(t, store, u.id); n != 0 {
		t.Errorf("after the stale push the user has %d ops, want 0", n)
	}
	before, err := b.Snapshot(ctx, u.id)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.PutSnapshot(ctx, stale, bus.Snapshot{Seq: before.Seq, Ciphertext: []byte("late")}); errs.KindOf(err) != errs.KeyGeneration {
		t.Errorf("stale snapshot: kind %d, want KeyGeneration (%v)", errs.KindOf(err), err)
	}
	if after, err := b.Snapshot(ctx, u.id); err != nil || string(after.Ciphertext) != string(before.Ciphertext) {
		t.Errorf("after the stale snapshot read %q (%v), want the reset's %q", after.Ciphertext, err, before.Ciphertext)
	}

	a := u.a
	a.DeviceGeneration, a.UserGeneration = generation(2), generation(2)
	push(t, b, a, 1)
	if n := countOps(t, store, u.id); n != 1 {
		t.Errorf("after the resetting device's push the user has %d ops, want 1", n)
	}
}
