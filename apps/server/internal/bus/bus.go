// Package bus holds the use cases. A use case opens its transaction, holds the rules, and
// calls db for SQL and row conversion.
package bus

import (
	"context"
	"time"

	"github.com/KOCEAN33/savetab/apps/server/internal/db"
	"github.com/KOCEAN33/savetab/apps/server/internal/platform/errs"
	"github.com/google/uuid"
)

type Bus struct {
	store *db.Store
}

func New(store *db.Store) *Bus { return &Bus{store: store} }

func (b *Bus) Ping(ctx context.Context) error { return b.store.Ping(ctx) }

// Cursor is a position in a list ordered by a time, then an id: the row a page ended at. The
// zero Cursor is before every row.
type Cursor struct {
	Time time.Time
	ID   uuid.UUID
}

// Caller is the device and user an access token stands for, with the account key generation
// each holds. A nil generation is none: a device that has proved no key, a user with no key.
type Caller struct {
	DeviceID         uuid.UUID
	UserID           uuid.UUID
	DeviceGeneration *int32
	UserGeneration   *int32
}

// Keyed reports whether the device has proved the user's current account key generation.
func (c Caller) Keyed() bool {
	return c.DeviceGeneration != nil && c.UserGeneration != nil && *c.DeviceGeneration == *c.UserGeneration
}

// RequireKeyed gives a KeyGeneration error unless the caller is keyed.
func (c Caller) RequireKeyed(op string) error {
	if c.Keyed() {
		return nil
	}
	return errs.New(errs.KeyGeneration, op, "the device has not proved the user's current account key")
}

// requireGeneration is RequireKeyed against the user's generation as read under the user's row
// lock, which a reset may have raised since the caller was authorized.
func (c Caller) requireGeneration(op string, userGeneration *int32) error {
	c.UserGeneration = userGeneration
	return c.RequireKeyed(op)
}
