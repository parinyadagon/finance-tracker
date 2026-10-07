package domain

import (
	"errors"
	"math"
	"time"
)

const UndoWindow = 10 * time.Second

var ErrUndoExpired = errors.New("undo capability unavailable")

// TransactionLifecycle changes only deletion state, preserving every financial
// field of any stored transaction shape (including Transfer and Adjustment).
type TransactionLifecycle struct {
	version              Version
	deletedAt, expiresAt time.Time
	tokenHash            [32]byte
}

func ReconstituteTransactionLifecycle(version Version, deletedAt, expiresAt time.Time, hash []byte) (TransactionLifecycle, error) {
	if !version.Valid() || (deletedAt.IsZero() && (!expiresAt.IsZero() || len(hash) != 0)) ||
		(!deletedAt.IsZero() && (!expiresAt.After(deletedAt) || len(hash) != 32)) {
		return TransactionLifecycle{}, errors.New("invalid transaction lifecycle state")
	}
	s := TransactionLifecycle{version: version, deletedAt: deletedAt.UTC(), expiresAt: expiresAt.UTC()}
	copy(s.tokenHash[:], hash)
	return s, nil
}

func (s TransactionLifecycle) Delete(expected Version, now time.Time, hash [32]byte) (TransactionLifecycle, error) {
	if !s.deletedAt.IsZero() || expected != s.version {
		return TransactionLifecycle{}, ErrTransactionVersionConflict
	}
	// Reserve both the Delete and Undo increments so an issued capability can
	// always restore without overflowing the persisted int32 version.
	if !expected.Valid() || s.version > math.MaxInt32-2 || now.IsZero() {
		return TransactionLifecycle{}, ErrInvalidVersion
	}
	s.version++
	s.deletedAt, s.expiresAt, s.tokenHash = now.UTC(), now.UTC().Add(UndoWindow), hash
	return s, nil
}

func (s TransactionLifecycle) Restore(hash [32]byte, now time.Time) (TransactionLifecycle, error) {
	if s.deletedAt.IsZero() || s.tokenHash != hash || now.IsZero() || !now.Before(s.expiresAt) || s.version == math.MaxInt32 {
		return TransactionLifecycle{}, ErrUndoExpired
	}
	s.version++
	s.deletedAt, s.expiresAt, s.tokenHash = time.Time{}, time.Time{}, [32]byte{}
	return s, nil
}

func (s TransactionLifecycle) Version() Version     { return s.version }
func (s TransactionLifecycle) DeletedAt() time.Time { return s.deletedAt }
func (s TransactionLifecycle) ExpiresAt() time.Time { return s.expiresAt }
func (s TransactionLifecycle) TokenHash() [32]byte  { return s.tokenHash }
