package postgres_test

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"reflect"
	"sync"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestTransactionLifecycleSnapshotPreservesDetailAndState(t *testing.T) {
	for _, kind := range []string{"income", "expense", "transfer", "adjustment"} {
		t.Run(kind, func(t *testing.T) {
			f := newEditFixture(t)
			ctx := incomeContext(t)
			repo := ledgerpostgres.NewRepository(f.runtime)
			other := insertLedgerUser(t, f.migrator, "snapshot_other")
			cash, second, note := "Cash", "Second", "Café"
			expected := application.TransactionDetailResult{TransactionResult: application.TransactionResult{
				ID: f.id, Type: kind, AmountMinor: 100, DestinationAccountID: &f.incomeFixture.input.DestinationAccountID,
				DestinationAccountName: &cash, CategoryID: &f.incomeFixture.input.CategoryID,
				Note: &note, OccurredAt: f.now, Version: 1,
			}, DestinationAccountArchived: true, CategoryArchived: true}
			if kind == "expense" {
				if _, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, f.input); err != nil {
					t.Fatal(err)
				}
				note = "แก้ไข"
				expected.AmountMinor, expected.Version = 150, 2
				expected.SourceAccountID, expected.SourceAccountName = &f.input.SourceAccountID, &second
				expected.DestinationAccountID, expected.DestinationAccountName = nil, nil
				expected.CategoryID = &f.input.CategoryID
				expected.SourceAccountArchived, expected.DestinationAccountArchived = true, false
			} else if kind == "transfer" || kind == "adjustment" {
				expected.CategoryID, expected.CategoryArchived = nil, false
				if kind == "transfer" {
					if _, err := f.migrator.Exec(`UPDATE transactions SET type='transfer',source_account_id=$2,category_id=NULL WHERE id=$1`, f.id, f.input.SourceAccountID); err != nil {
						t.Fatal(err)
					}
					expected.SourceAccountID, expected.SourceAccountName, expected.SourceAccountArchived = &f.input.SourceAccountID, &second, true
				} else if _, err := f.migrator.Exec(`UPDATE transactions SET type='adjustment',category_id=NULL WHERE id=$1`, f.id); err != nil {
					t.Fatal(err)
				}
			}
			if expected.CategoryID != nil {
				var name string
				if err := f.migrator.Get(&name, `SELECT name FROM categories WHERE id=$1`, *expected.CategoryID); err != nil {
					t.Fatal(err)
				}
				expected.CategoryName = &name
			}
			if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=clock_timestamp() WHERE user_id=$1`, f.owner); err != nil {
				t.Fatal(err)
			}
			if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=clock_timestamp() WHERE user_id=$1`, f.owner); err != nil {
				t.Fatal(err)
			}
			var hash [32]byte
			assertSnapshots := func(deleted bool) {
				t.Helper()
				var stored struct {
					Version int32        `db:"version"`
					Deleted sql.NullTime `db:"deleted_at"`
					Expires sql.NullTime `db:"undo_expires_at"`
					Hash    []byte       `db:"undo_token_hash"`
				}
				if err := f.migrator.Get(&stored, `SELECT version,deleted_at,undo_expires_at,undo_token_hash FROM transactions WHERE id=$1`, f.id); err != nil {
					t.Fatal(err)
				}
				if stored.Version != expected.Version || stored.Deleted.Valid != deleted || stored.Expires.Valid != deleted {
					t.Fatal("stored lifecycle state differs from expected version or deletion state")
				}
				if deleted && (!bytes.Equal(stored.Hash, hash[:]) || stored.Expires.Time.Sub(stored.Deleted.Time) != domain.UndoWindow) {
					t.Fatal("stored Undo capability differs from issued capability or expiry window")
				}
				if !deleted && len(stored.Hash) != 0 {
					t.Fatal("active transaction retains an Undo capability")
				}
				assertSnapshot := func(snapshot application.TransactionLifecycleSnapshot) {
					t.Helper()
					if !reflect.DeepEqual(snapshot.Detail, expected) {
						t.Fatalf("snapshot detail=%#v want=%#v", snapshot.Detail, expected)
					}
					state := snapshot.Lifecycle
					var storedHash [32]byte
					copy(storedHash[:], stored.Hash)
					if int32(state.Version()) != stored.Version || !state.DeletedAt().Equal(stored.Deleted.Time) || !state.ExpiresAt().Equal(stored.Expires.Time) || state.TokenHash() != storedHash {
						t.Fatal("snapshot lifecycle differs from stored version, timestamps or capability hash")
					}
				}
				err := repo.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
					for _, lock := range []bool{false, true} {
						snapshot, err := tx.ReadLifecycle(ctx, domain.UserID(f.owner), domain.TransactionID(f.id), lock)
						if err != nil {
							return err
						}
						assertSnapshot(snapshot)
						if _, err := tx.ReadLifecycle(ctx, domain.UserID(other), domain.TransactionID(f.id), lock); !errors.Is(err, application.ErrTransactionNotFound) {
							t.Fatalf("foreign lifecycle read error=%v", err)
						}
						if _, err := tx.ReadLifecycle(ctx, domain.UserID(f.owner), domain.TransactionID("00000000-0000-0000-0000-000000000000"), lock); !errors.Is(err, application.ErrTransactionNotFound) {
							t.Fatalf("missing lifecycle read error=%v", err)
						}
					}
					if deleted {
						snapshot, err := tx.FindUndo(ctx, domain.UserID(f.owner), hash)
						if err != nil {
							return err
						}
						assertSnapshot(snapshot)
					} else if _, err := tx.FindUndo(ctx, domain.UserID(f.owner), hash); !errors.Is(err, application.ErrTransactionNotFound) {
						t.Fatalf("active Undo lookup error=%v", err)
					}
					if _, err := tx.FindUndo(ctx, domain.UserID(other), hash); !errors.Is(err, application.ErrTransactionNotFound) {
						t.Fatalf("foreign Undo lookup error=%v", err)
					}
					if _, err := tx.FindUndo(ctx, domain.UserID(f.owner), [32]byte{1}); !errors.Is(err, application.ErrTransactionNotFound) {
						t.Fatalf("missing Undo lookup error=%v", err)
					}
					return nil
				})
				if err != nil {
					t.Fatal(err)
				}
			}
			assertSnapshots(false)
			service := lifecycleService(f)
			deleted, err := service.DeleteTransaction(ctx, f.owner, f.id, expected.Version)
			if err != nil {
				t.Fatal(err)
			}
			hash, err = application.UndoTokenHash(deleted.UndoToken)
			if err != nil {
				t.Fatal(err)
			}
			expected.Version++
			assertSnapshots(true)
			if _, err := service.UndoTransaction(ctx, f.owner, deleted.UndoToken); err != nil {
				t.Fatal(err)
			}
			expected.Version++
			assertSnapshots(false)
		})
	}
}

func TestTransactionLifecycleSnapshotRowLock(t *testing.T) {
	f := newEditFixture(t)
	ctx, cancel := context.WithCancel(incomeContext(t))
	repo := ledgerpostgres.NewRepository(f.runtime)
	acquired, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	holderDone := make(chan struct{})
	workers := []<-chan struct{}{holderDone}
	t.Cleanup(func() {
		once.Do(func() { close(release) })
		cancel()
		for _, done := range workers {
			select {
			case <-done:
			case <-time.After(5 * time.Second):
				t.Error("row lock worker did not stop during cleanup")
			}
		}
	})
	holder := make(chan error, 1)
	go func() {
		defer close(holderDone)
		holder <- repo.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
			if _, err := tx.ReadLifecycle(ctx, domain.UserID(f.owner), domain.TransactionID(f.id), true); err != nil {
				return err
			}
			close(acquired)
			select {
			case <-release:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		})
	}()
	select {
	case <-acquired:
	case err := <-holder:
		t.Fatalf("row lock was not acquired: %v", err)
	case <-ctx.Done():
		t.Fatal("row lock acquisition timed out")
	}
	updated := make(chan error, 1)
	updateDone := make(chan struct{})
	workers = append(workers, updateDone)
	go func() {
		defer close(updateDone)
		_, err := f.migrator.ExecContext(ctx, `UPDATE transactions SET note='after row lock' WHERE id=$1`, f.id)
		updated <- err
	}()
	waitForIncomeLock(t, f.migrator, "transactions")
	once.Do(func() { close(release) })
	for _, done := range []<-chan error{holder, updated} {
		select {
		case err := <-done:
			if err != nil {
				t.Fatal(err)
			}
		case <-ctx.Done():
			t.Fatal("row lock operation did not finish after release")
		}
	}
	detail, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
	if err != nil || detail.Note == nil || *detail.Note != "after row lock" {
		t.Fatalf("waiting update did not commit after release: %v", err)
	}
}
