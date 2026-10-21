package domain

import (
	"errors"
	"math"
	"testing"
	"time"
)

func TestTransactionLifecycleDeadlineAndVersions(t *testing.T) {
	now := time.Date(2026, 10, 7, 12, 0, 0, 0, time.UTC)
	hash := [32]byte{1}
	active, err := ReconstituteTransactionLifecycle(1, time.Time{}, time.Time{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	deleted, err := active.Delete(1, now, hash)
	if err != nil || deleted.Version() != 2 || deleted.ExpiresAt() != now.Add(10*time.Second) {
		t.Fatalf("delete=%+v err=%v", deleted, err)
	}
	for _, delta := range []time.Duration{-time.Nanosecond, 0, time.Nanosecond} {
		restored, err := deleted.Restore(hash, deleted.ExpiresAt().Add(delta))
		if delta < 0 {
			if err != nil || restored.Version() != 3 || !restored.DeletedAt().IsZero() || restored.TokenHash() != ([32]byte{}) {
				t.Fatalf("restore=%+v err=%v", restored, err)
			}
		} else if !errors.Is(err, ErrUndoExpired) {
			t.Fatalf("boundary=%s err=%v", delta, err)
		}
	}
	if _, err := deleted.Restore([32]byte{2}, now); !errors.Is(err, ErrUndoExpired) {
		t.Fatal(err)
	}
	if _, err := active.Restore(hash, now); !errors.Is(err, ErrUndoExpired) {
		t.Fatal(err)
	}
	if _, err := active.Delete(2, now, hash); !errors.Is(err, ErrTransactionVersionConflict) {
		t.Fatal(err)
	}
	for _, version := range []Version{math.MaxInt32 - 1, math.MaxInt32} {
		s, _ := ReconstituteTransactionLifecycle(version, time.Time{}, time.Time{}, nil)
		if _, err := s.Delete(version, now, hash); !errors.Is(err, ErrInvalidVersion) {
			t.Fatalf("version=%d err=%v", version, err)
		}
	}
}

func TestTransactionLifecycleRejectsInvalidPersistedState(t *testing.T) {
	now := time.Now()
	for _, tc := range []struct {
		v               Version
		deleted, expiry time.Time
		hash            []byte
	}{
		{0, time.Time{}, time.Time{}, nil}, {1, time.Time{}, now, nil}, {1, now, now, make([]byte, 32)},
		{1, now, now.Add(time.Second), make([]byte, 31)}, {1, time.Time{}, time.Time{}, make([]byte, 32)},
	} {
		if _, err := ReconstituteTransactionLifecycle(tc.v, tc.deleted, tc.expiry, tc.hash); err == nil {
			t.Fatalf("accepted %+v", tc)
		}
	}
}
