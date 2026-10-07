package postgres_test

import (
	"context"
	"errors"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"math"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"
)

type failingLifecycleClock struct {
	application.TransactionLifecycleTransaction
	calls, failAt int
}

func (tx *failingLifecycleClock) DatabaseNow(ctx context.Context) (time.Time, error) {
	tx.calls++
	if tx.calls == tx.failAt {
		return time.Time{}, errors.New("clock read failed")
	}
	return tx.TransactionLifecycleTransaction.DatabaseNow(ctx)
}

type failingClockUnitOfWork struct {
	application.TransactionLifecycleUnitOfWork
	failAt int
}

func (u failingClockUnitOfWork) WithinTransactionLifecycle(ctx context.Context, fn func(application.TransactionLifecycleTransaction) error) error {
	return u.TransactionLifecycleUnitOfWork.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
		return fn(&failingLifecycleClock{TransactionLifecycleTransaction: tx, failAt: u.failAt})
	})
}

func TestTransactionLifecycleClockFailureRollsBackWithoutToken(t *testing.T) {
	for _, failAt := range []int{1, 2} {
		f := newEditFixture(t)
		var before, after string
		if err := f.migrator.Get(&before, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, f.id); err != nil {
			t.Fatal(err)
		}
		uow := failingClockUnitOfWork{TransactionLifecycleUnitOfWork: ledgerpostgres.NewRepository(f.runtime), failAt: failAt}
		result, err := application.NewTransactionLifecycleService(uow, ledgertoken.UndoGenerator{}).DeleteTransaction(context.Background(), f.owner, f.id, 1)
		if err == nil || result != (application.DeleteTransactionResult{}) {
			t.Fatal("clock failure returned success/capability")
		}
		if err := f.migrator.Get(&after, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, f.id); err != nil || before != after {
			t.Fatalf("clock %d failure did not roll back: %v", failAt, err)
		}
	}
}

func lifecycleService(f editFixture) *application.TransactionLifecycleService {
	return application.NewTransactionLifecycleService(ledgerpostgres.NewRepository(f.runtime), ledgertoken.UndoGenerator{})
}

func TestTransactionCleanupBatchesAndMultipleWorkers(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at,deleted_at,undo_expires_at,undo_token_hash)
	 SELECT gen_random_uuid(),user_id,type,amount_minor,destination_account_id,category_id,occurred_at,clock_timestamp()-interval '11 seconds',clock_timestamp()-interval '1 second',decode(repeat('01',32),'hex') FROM transactions CROSS JOIN generate_series(1,501) WHERE id=$1`, f.id); err != nil {
		t.Fatal(err)
	}
	counts := make(chan int64, 2)
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() { n, err := repo.CleanupExpiredTransactions(ctx, 500); counts <- n; errs <- err }()
	}
	a, b := <-counts, <-counts
	for i := 0; i < 2; i++ {
		if err := <-errs; err != nil {
			t.Fatal(err)
		}
	}
	if a+b != 501 || a > 500 || b > 500 {
		t.Fatalf("batches=%d,%d", a, b)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	if _, err := f.edits.ReadTransaction(ctx, f.owner, f.id); err != nil {
		t.Fatalf("active row purged: %v", err)
	}
}

func TestTransactionLifecycleBalanceRangeRollback(t *testing.T) {
	for _, operation := range []string{"delete", "undo"} {
		t.Run(operation, func(t *testing.T) {
			f := newEditFixture(t)
			ctx := incomeContext(t)
			s := lifecycleService(f)
			raw := ""
			if operation == "undo" {
				deleted, err := s.DeleteTransaction(ctx, f.owner, f.id, 1)
				if err != nil {
					t.Fatal(err)
				}
				raw = deleted.UndoToken
			}
			opening := int64(math.MinInt64)
			if operation == "undo" {
				opening = math.MaxInt64 - 50
			}
			if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.incomeFixture.input.DestinationAccountID, opening); err != nil {
				t.Fatal(err)
			}
			var err error
			if operation == "undo" {
				_, err = s.UndoTransaction(ctx, f.owner, raw)
			} else {
				// A later Expense is valid while the Income remains; deleting Income
				// would make that historical balance fall below BIGINT.
				if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,category_id,occurred_at) VALUES(gen_random_uuid(),$1,'expense',50,$2,$3,$4)`, f.owner, f.incomeFixture.input.DestinationAccountID, f.input.CategoryID, f.now.Add(1)); err != nil {
					t.Fatal(err)
				}
				_, err = s.DeleteTransaction(ctx, f.owner, f.id, 1)
			}
			var validation *application.ValidationError
			if !errors.As(err, &validation) {
				t.Fatalf("range error=%v", err)
			}
			var unchanged bool
			if err := f.migrator.Get(&unchanged, `SELECT version=$2 AND (deleted_at IS NOT NULL)=$3 FROM transactions WHERE id=$1`, f.id, map[string]int{"delete": 1, "undo": 2}[operation], operation == "undo"); err != nil || !unchanged {
				t.Fatalf("partial mutation=%v err=%v", unchanged, err)
			}
		})
	}
}
func TestTransactionLifecycleFinancialEffectsAndIsolation(t *testing.T) {
	for _, kind := range []string{"income", "expense", "transfer", "adjustment"} {
		t.Run(kind, func(t *testing.T) {
			f := newEditFixture(t)
			ctx := incomeContext(t)
			repo := ledgerpostgres.NewRepository(f.runtime)
			switch kind {
			case "expense":
				if _, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, f.input); err != nil {
					t.Fatal(err)
				}
			case "transfer":
				if _, err := f.migrator.Exec(`UPDATE transactions SET type='transfer',source_account_id=$2,category_id=NULL WHERE id=$1`, f.id, f.input.SourceAccountID); err != nil {
					t.Fatal(err)
				}
			case "adjustment":
				if _, err := f.migrator.Exec(`UPDATE transactions SET type='adjustment',category_id=NULL,note='reason' WHERE id=$1`, f.id); err != nil {
					t.Fatal(err)
				}
			}
			before, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
			if err != nil {
				t.Fatal(err)
			}
			balances, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
			if err != nil {
				t.Fatal(err)
			}
			s := lifecycleService(f)
			other := insertLedgerUser(t, f.migrator, "other_lifecycle")
			if _, err := s.DeleteTransaction(ctx, other, f.id, before.Version); !errors.Is(err, application.ErrTransactionNotFound) {
				t.Fatal(err)
			}
			deleted, err := s.DeleteTransaction(ctx, f.owner, f.id, before.Version)
			if err != nil {
				t.Fatal(err)
			}
			var safe bool
			if err := f.migrator.Get(&safe, `SELECT version=$2 AND undo_expires_at-deleted_at=interval '10 seconds' AND octet_length(undo_token_hash)=32 AND encode(undo_token_hash,'hex')<>$3 FROM transactions WHERE id=$1`, f.id, before.Version+1, deleted.UndoToken); err != nil || !safe {
				t.Fatalf("state=%v err=%v", safe, err)
			}
			if _, err := f.edits.ReadTransaction(ctx, f.owner, f.id); !errors.Is(err, application.ErrTransactionNotFound) {
				t.Fatal(err)
			}
			if _, err := s.UndoTransaction(ctx, other, deleted.UndoToken); !errors.Is(err, domain.ErrUndoExpired) {
				t.Fatal(err)
			}
			page, err := application.NewTransactionListService(repo).ListTransactions(ctx, f.owner, application.TransactionListInput{Page: 1, PageSize: 20, Sort: "newest"})
			if err != nil || page.Total != 0 || len(page.Items) != 0 {
				t.Fatalf("deleted list=%+v err=%v", page, err)
			}
			without, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
			if err != nil {
				t.Fatal(err)
			}
			for i, a := range without {
				want := balances[i].BalanceMinor
				if before.SourceAccountID != nil && a.ID == *before.SourceAccountID {
					want += before.AmountMinor
				}
				if before.DestinationAccountID != nil && a.ID == *before.DestinationAccountID {
					want -= before.AmountMinor
				}
				if a.BalanceMinor != want {
					t.Fatalf("deleted balance=%d want=%d", a.BalanceMinor, want)
				}
			}
			restored, err := s.UndoTransaction(ctx, f.owner, deleted.UndoToken)
			if err != nil || restored.Version != before.Version+2 {
				t.Fatalf("restore=%+v err=%v", restored, err)
			}
			restored.Version = before.Version
			if !reflect.DeepEqual(before, restored) {
				t.Fatalf("financial fields changed before=%+v after=%+v", before, restored)
			}
			after, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
			if err != nil || !reflect.DeepEqual(balances, after) {
				t.Fatalf("balances changed err=%v", err)
			}
			if _, err := s.UndoTransaction(ctx, f.owner, deleted.UndoToken); !errors.Is(err, domain.ErrUndoExpired) {
				t.Fatal(err)
			}
			if n, err := repo.CleanupExpiredTransactions(ctx, 500); err != nil || n != 0 {
				t.Fatalf("purged restored n=%d err=%v", n, err)
			}
		})
	}
}

func TestTransactionLifecycleConcurrentUndoAndExpiredCleanup(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	s := lifecycleService(f)
	repo := ledgerpostgres.NewRepository(f.runtime)
	deleted, err := s.DeleteTransaction(ctx, f.owner, f.id, 1)
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	out := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); _, err := s.UndoTransaction(ctx, f.owner, deleted.UndoToken); out <- err }()
	}
	wg.Wait()
	close(out)
	success, expired := 0, 0
	for err := range out {
		if err == nil {
			success++
		} else if errors.Is(err, domain.ErrUndoExpired) {
			expired++
		} else {
			t.Fatal(err)
		}
	}
	if success != 1 || expired != 1 {
		t.Fatalf("success=%d expired=%d", success, expired)
	}
	deleted, err = s.DeleteTransaction(ctx, f.owner, f.id, 3)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=clock_timestamp()-interval '11 seconds',undo_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, f.id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.UndoTransaction(ctx, f.owner, deleted.UndoToken); !errors.Is(err, domain.ErrUndoExpired) {
		t.Fatal(err)
	}
	if n, err := repo.CleanupExpiredTransactions(ctx, 500); err != nil || n != 1 {
		t.Fatalf("cleanup n=%d err=%v", n, err)
	}
	if _, err := s.UndoTransaction(ctx, f.owner, deleted.UndoToken); !errors.Is(err, domain.ErrUndoExpired) {
		t.Fatal(err)
	}
	if n, err := repo.CleanupExpiredTransactions(ctx, 500); err != nil || n != 0 {
		t.Fatalf("repeat n=%d err=%v", n, err)
	}
}

func TestTransactionLifecycleDeleteRechecksMovedAccountAfterLock(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	blocker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE id IN ($1,$2) ORDER BY id FOR UPDATE`, f.incomeFixture.input.DestinationAccountID, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	out := make(chan error, 1)
	go func() { _, err := lifecycleService(f).DeleteTransaction(ctx, f.owner, f.id, 1); out <- err }()
	waitForIncomeLock(t, f.migrator, "accounts")
	if _, err := blocker.ExecContext(ctx, `UPDATE transactions SET destination_account_id=$2,version=2 WHERE id=$1`, f.id, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	var conflict *application.TransactionConflictError
	if err := <-out; !errors.As(err, &conflict) || conflict.Current.Version != 2 {
		t.Fatalf("conflict=%v", err)
	}
}

func TestTransactionLifecycleWaitsThenUsesFreshExpiryAndCleanupSkipsLocks(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	s := lifecycleService(f)
	deleted, err := s.DeleteTransaction(ctx, f.owner, f.id, 1)
	if err != nil {
		t.Fatal(err)
	}
	blocker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.incomeFixture.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	out := make(chan error, 1)
	go func() { _, err := s.UndoTransaction(ctx, f.owner, deleted.UndoToken); out <- err }()
	waitForIncomeLock(t, f.migrator, "accounts")
	if _, err := blocker.ExecContext(ctx, `UPDATE transactions SET deleted_at=clock_timestamp()-interval '11 seconds',undo_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, f.id); err != nil {
		t.Fatal(err)
	}
	if n, err := ledgerpostgres.NewRepository(f.runtime).CleanupExpiredTransactions(ctx, 500); err != nil || n != 0 {
		t.Fatalf("locked row n=%d err=%v", n, err)
	}
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	if err := <-out; !errors.Is(err, domain.ErrUndoExpired) {
		t.Fatal(err)
	}
}

func TestTransactionLifecycleRollbackOnWriteAndCommitFailure(t *testing.T) {
	for _, operation := range []string{"delete", "undo"} {
		for _, stage := range []string{"write", "commit"} {
			t.Run(operation+stage, func(t *testing.T) {
				f := newEditFixture(t)
				ctx := context.Background()
				s := lifecycleService(f)
				raw := ""
				if operation == "undo" {
					deleted, err := s.DeleteTransaction(ctx, f.owner, f.id, 1)
					if err != nil {
						t.Fatal(err)
					}
					raw = deleted.UndoToken
				}
				var before string
				if err := f.migrator.Get(&before, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, f.id); err != nil {
					t.Fatal(err)
				}
				if _, err := f.migrator.Exec(`CREATE FUNCTION reject_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SECRET_FAILURE'; END $$`); err != nil {
					t.Fatal(err)
				}
				trigger := `CREATE TRIGGER reject_lifecycle BEFORE UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION reject_lifecycle()`
				if stage == "commit" {
					trigger = `CREATE CONSTRAINT TRIGGER reject_lifecycle AFTER UPDATE ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_lifecycle()`
				}
				if _, err := f.migrator.Exec(trigger); err != nil {
					t.Fatal(err)
				}
				var err error
				if operation == "delete" {
					result, e := s.DeleteTransaction(ctx, f.owner, f.id, 1)
					err = e
					if result.UndoToken != "" {
						t.Fatal("token from rolled back delete")
					}
				} else {
					result, e := s.UndoTransaction(ctx, f.owner, raw)
					err = e
					if result.ID != "" {
						t.Fatal("success from rolled back undo")
					}
				}
				if err == nil || strings.Contains(err.Error(), "SECRET") {
					t.Fatalf("unsafe error=%v", err)
				}
				var after string
				if err := f.migrator.Get(&after, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, f.id); err != nil || before != after {
					t.Fatalf("rollback err=%v", err)
				}
			})
		}
	}
}
