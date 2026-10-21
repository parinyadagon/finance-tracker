package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type transferFixture struct {
	incomeFixture
	transfers       *application.TransferService
	edits           *application.TransactionEditService
	input           application.CreateTransferInput
	expenseCategory string
}

func newTransferFixture(t *testing.T) transferFixture {
	t.Helper()
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=100000 WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	b, err := application.NewAccountService(repo, repo).CreateAccount(context.Background(), f.owner, application.CreateAccountInput{Name: "Bank", AccountType: "bank", OpeningBalanceMinor: 200000, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	return transferFixture{incomeFixture: f, transfers: application.NewTransferService(repo, func() time.Time { return f.now }), edits: application.NewTransactionEditService(repo, repo, func() time.Time { return f.now }), input: application.CreateTransferInput{SourceAccountID: f.input.DestinationAccountID, DestinationAccountID: b.ID, AmountMinor: 10000, Note: " Cafe\u0301 ", OccurredAt: f.now}, expenseCategory: category}
}

func assertTransferBalances(t *testing.T, f transferFixture, source, destination int64) {
	t.Helper()
	accounts, err := ledgerpostgres.NewRepository(f.runtime).ListActiveAccounts(context.Background(), domain.UserID(f.owner))
	if err != nil {
		t.Fatal(err)
	}
	if len(accounts) != 2 {
		t.Fatalf("accounts=%#v", accounts)
	}
	for _, account := range accounts {
		want := source
		if account.ID == f.input.DestinationAccountID {
			want = destination
		}
		if account.BalanceMinor != want {
			t.Fatalf("account %s balance=%d want=%d", account.ID, account.BalanceMinor, want)
		}
	}
}

func TestTransferRepositoryExactMoneyOracleAllConversionsReplayAndLifecycle(t *testing.T) {
	f := newTransferFixture(t)
	ctx := context.Background()
	first, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-oracle-first-123", f.input)
	if err != nil || first.ID == "" || first.Version != 1 {
		t.Fatalf("first=%#v err=%v", first, err)
	}
	assertTransferBalances(t, f, 90000, 210000)
	canonical := f.input
	canonical.Note, canonical.OccurredAt = "Café", f.now.In(time.FixedZone("Bangkok", 7*3600))
	replay, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-oracle-first-123", canonical)
	if err != nil || replay != first {
		t.Fatalf("replay=%#v err=%v", replay, err)
	}
	changed := f.input
	changed.AmountMinor++
	if _, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-oracle-first-123", changed); !errors.Is(err, application.ErrIdempotencyConflict) {
		t.Fatalf("changed body=%v", err)
	}
	assertTransferBalances(t, f, 90000, 210000)
	opposite := f.input
	opposite.SourceAccountID, opposite.DestinationAccountID, opposite.AmountMinor = f.input.DestinationAccountID, f.input.SourceAccountID, 4000
	if _, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-oracle-other-123", opposite); err != nil {
		t.Fatal(err)
	}
	assertTransferBalances(t, f, 94000, 206000)
	version := int32(1)
	for _, step := range []struct {
		kind, category string
		a, b           int64
	}{
		{"transfer", "", 89000, 211000},
		{"income", f.incomeFixture.input.CategoryID, 104000, 211000},
		{"expense", f.expenseCategory, 89000, 196000},
		{"transfer", "", 89000, 211000},
		{"expense", f.expenseCategory, 89000, 196000},
		{"income", f.incomeFixture.input.CategoryID, 104000, 211000},
		{"transfer", "", 89000, 211000},
	} {
		input := application.UpdateTransactionInput{Type: step.kind, CategoryID: step.category, AmountMinor: 15000, OccurredAt: f.now, Version: version}
		if step.kind != "income" {
			input.SourceAccountID = f.input.SourceAccountID
		}
		if step.kind != "expense" {
			input.DestinationAccountID = f.input.DestinationAccountID
		}
		updated, err := f.edits.UpdateTransaction(ctx, f.owner, first.ID, input)
		version++
		if err != nil || updated.ID != first.ID || updated.Version != version || updated.Type != step.kind {
			t.Fatalf("%s=%#v err=%v", step.kind, updated, err)
		}
		if step.kind == "transfer" && (updated.CategoryID != nil || updated.SourceAccountID == nil || updated.DestinationAccountID == nil) {
			t.Fatalf("transfer shape=%#v", updated)
		}
		if step.kind == "income" && updated.SourceAccountID != nil || step.kind == "expense" && updated.DestinationAccountID != nil {
			t.Fatalf("unused reference=%#v", updated)
		}
		assertTransferBalances(t, f, step.a, step.b)
	}
	lifecycle := application.NewTransactionLifecycleService(ledgerpostgres.NewRepository(f.runtime), ledgertoken.UndoGenerator{})
	deleted, err := lifecycle.DeleteTransaction(ctx, f.owner, first.ID, version)
	if err != nil {
		t.Fatal(err)
	}
	assertTransferBalances(t, f, 104000, 196000)
	replay, err = f.transfers.CreateTransfer(ctx, f.owner, "transfer-oracle-first-123", f.input)
	if err != nil || replay != first {
		t.Fatalf("replay deleted=%#v err=%v", replay, err)
	}
	restored, err := lifecycle.UndoTransaction(ctx, f.owner, deleted.UndoToken)
	if err != nil || restored.ID != first.ID || restored.Version != version+2 {
		t.Fatalf("undo=%#v err=%v", restored, err)
	}
	assertTransferBalances(t, f, 89000, 211000)
	assertTableCount(t, f.migrator, "transactions", 2)
	assertTableCount(t, f.migrator, "idempotency_records", 2)
	var complete bool
	if err := f.migrator.Get(&complete, `SELECT t.category_id IS NULL AND s.first_used_at IS NOT NULL AND d.first_used_at IS NOT NULL AND i.resource_id=t.id AND i.response_metadata->>'version'='1' FROM transactions t JOIN accounts s ON s.id=t.source_account_id JOIN accounts d ON d.id=t.destination_account_id JOIN idempotency_records i ON i.resource_id=t.id WHERE t.id=$1`, first.ID); err != nil || !complete {
		t.Fatalf("complete=%v err=%v", complete, err)
	}
}

func TestTransferRepositoryRollsBackClaimInsertBothMarkersFinalizeAndDeferredCommit(t *testing.T) {
	for _, stage := range []string{"claim", "insert", "first marker", "second marker", "complete", "commit"} {
		t.Run(stage, func(t *testing.T) {
			f := newTransferFixture(t)
			if _, err := f.migrator.Exec(`CREATE FUNCTION reject_transfer() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SECRET_TRANSFER_FAILURE'; END $$`); err != nil {
				t.Fatal(err)
			}
			trigger := `CREATE TRIGGER reject_transfer_stage BEFORE INSERT ON transactions FOR EACH ROW EXECUTE FUNCTION reject_transfer()`
			switch stage {
			case "first marker", "second marker":
				ids := []string{f.input.SourceAccountID, f.input.DestinationAccountID}
				sort.Strings(ids)
				id := ids[0]
				if stage == "second marker" {
					id = ids[1]
				}
				trigger = fmt.Sprintf(`CREATE TRIGGER reject_transfer_stage BEFORE UPDATE ON accounts FOR EACH ROW WHEN (NEW.id='%s'::uuid) EXECUTE FUNCTION reject_transfer()`, id)
			case "claim":
				trigger = `CREATE TRIGGER reject_transfer_stage BEFORE INSERT ON idempotency_records FOR EACH ROW EXECUTE FUNCTION reject_transfer()`
			case "complete":
				trigger = `CREATE TRIGGER reject_transfer_stage BEFORE UPDATE ON idempotency_records FOR EACH ROW EXECUTE FUNCTION reject_transfer()`
			case "commit":
				trigger = `CREATE CONSTRAINT TRIGGER reject_transfer_stage AFTER INSERT ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_transfer()`
			}
			if _, err := f.migrator.Exec(trigger); err != nil {
				t.Fatal(err)
			}
			result, err := f.transfers.CreateTransfer(context.Background(), f.owner, "transfer-fault-retry-123", f.input)
			if err == nil || result != (application.TransferResult{}) {
				t.Fatalf("result=%#v err=%v", result, err)
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 0)
			var used int
			if err := f.migrator.Get(&used, `SELECT count(*) FROM accounts WHERE first_used_at IS NOT NULL`); err != nil || used != 0 {
				t.Fatalf("used=%d err=%v", used, err)
			}
			assertTransferBalances(t, f, 100000, 200000)
			table := "transactions"
			if strings.Contains(stage, "marker") {
				table = "accounts"
			}
			if stage == "claim" || stage == "complete" {
				table = "idempotency_records"
			}
			if _, err := f.migrator.Exec(`DROP TRIGGER reject_transfer_stage ON ` + table); err != nil {
				t.Fatal(err)
			}
			if _, err := f.transfers.CreateTransfer(context.Background(), f.owner, "transfer-fault-retry-123", f.input); err != nil {
				t.Fatal(err)
			}
			assertTransferBalances(t, f, 90000, 210000)
			assertTableCount(t, f.migrator, "transactions", 1)
			assertTableCount(t, f.migrator, "idempotency_records", 1)
		})
	}
}

type observedTransferUOW struct {
	base        application.TransferUnitOfWork
	afterClaim  func(bool) error
	afterInsert func() error
	locks       *[]string
}

func (o *observedTransferUOW) WithinTransferTransaction(ctx context.Context, fn func(application.TransferTransaction) (bool, error)) error {
	return o.base.WithinTransferTransaction(ctx, func(tx application.TransferTransaction) (bool, error) {
		return fn(&observedTransferTx{TransferTransaction: tx, observer: o})
	})
}

type observedTransferTx struct {
	application.TransferTransaction
	observer *observedTransferUOW
}

func (tx *observedTransferTx) Claim(ctx context.Context, r idempotency.Request) (bool, error) {
	claimed, err := tx.TransferTransaction.Claim(ctx, r)
	if err == nil && tx.observer.afterClaim != nil {
		err = tx.observer.afterClaim(claimed)
	}
	return claimed, err
}
func (tx *observedTransferTx) InsertTransfer(ctx context.Context, v domain.Transaction) error {
	if err := tx.TransferTransaction.InsertTransfer(ctx, v); err != nil {
		return err
	}
	if tx.observer.afterInsert != nil {
		return tx.observer.afterInsert()
	}
	return nil
}
func (tx *observedTransferTx) LockAccount(ctx context.Context, owner domain.UserID, id domain.AccountID) (domain.FinancialAccount, error) {
	if tx.observer.locks != nil {
		*tx.observer.locks = append(*tx.observer.locks, string(id))
	}
	return tx.TransferTransaction.LockAccount(ctx, owner, id)
}

type transferOutcome struct {
	result application.TransferResult
	err    error
}

func startTransfer(ctx context.Context, s *application.TransferService, owner, key string, input application.CreateTransferInput) <-chan transferOutcome {
	out := make(chan transferOutcome, 1)
	go func() { v, err := s.CreateTransfer(ctx, owner, key, input); out <- transferOutcome{v, err} }()
	return out
}
func receiveTransfer(t *testing.T, out <-chan transferOutcome) transferOutcome {
	t.Helper()
	select {
	case result := <-out:
		return result
	case <-time.After(10 * time.Second):
		t.Fatal("Transfer did not finish")
		return transferOutcome{}
	}
}

func TestTransferRepositorySameKeyConcurrencyAndOpposingLockOrder(t *testing.T) {
	for _, mode := range []string{"same key", "changed key body", "opposing", "rollback takeover"} {
		t.Run(mode, func(t *testing.T) {
			f := newTransferFixture(t)
			ctx := incomeContext(t)
			blocked, release := make(chan struct{}), make(chan struct{})
			var once sync.Once
			t.Cleanup(func() { once.Do(func() { close(release) }) })
			locks := []string{}
			observer := &observedTransferUOW{base: ledgerpostgres.NewRepository(f.runtime), locks: &locks}
			barrier := func() error {
				close(blocked)
				select {
				case <-release:
					return nil
				case <-ctx.Done():
					return ctx.Err()
				}
			}
			if mode == "opposing" {
				observer.afterInsert = barrier
			} else {
				observer.afterClaim = func(claimed bool) error {
					if !claimed {
						return errors.New("leader did not claim")
					}
					if err := barrier(); err != nil {
						return err
					}
					if mode == "rollback takeover" {
						return errors.New("injected claim rollback")
					}
					return nil
				}
			}
			leader := application.NewTransferService(observer, func() time.Time { return f.now })
			first := startTransfer(ctx, leader, f.owner, "transfer-concurrent-first", f.input)
			select {
			case <-blocked:
			case <-ctx.Done():
				t.Fatal("leader barrier missing")
			}
			input, key := f.input, "transfer-concurrent-first"
			if mode == "changed key body" {
				input.AmountMinor++
			}
			if mode == "opposing" {
				key = "transfer-concurrent-other"
				input.SourceAccountID, input.DestinationAccountID, input.AmountMinor = f.input.DestinationAccountID, f.input.SourceAccountID, 4000
			}
			second := startTransfer(ctx, f.transfers, f.owner, key, input)
			table := "idempotency_records"
			if mode == "opposing" {
				table = "accounts"
			}
			waitForIncomeLock(t, f.migrator, table)
			once.Do(func() { close(release) })
			a, b := receiveTransfer(t, first), receiveTransfer(t, second)
			if mode == "rollback takeover" {
				if a.err == nil || b.err != nil {
					t.Fatalf("leader=%v follower=%v", a.err, b.err)
				}
			} else if a.err != nil {
				t.Fatal(a.err)
			}
			if mode == "changed key body" {
				if !errors.Is(b.err, application.ErrIdempotencyConflict) {
					t.Fatalf("changed=%v", b.err)
				}
			} else if b.err != nil {
				t.Fatal(b.err)
			}
			if mode == "same key" && a.result != b.result {
				t.Fatalf("duplicate results=%#v %#v", a.result, b.result)
			}
			if mode == "opposing" {
				assertTransferBalances(t, f, 94000, 206000)
				assertTableCount(t, f.migrator, "transactions", 2)
				if len(locks) != 2 || locks[0] > locks[1] {
					t.Fatalf("locks=%v", locks)
				}
			} else {
				assertTransferBalances(t, f, 90000, 210000)
				assertTableCount(t, f.migrator, "transactions", 1)
			}
		})
	}
}

func TestTransferRepositoryBothSidesRangesAndLatestReferenceState(t *testing.T) {
	for _, side := range []string{"source", "destination"} {
		for _, fault := range []string{"range", "future range", "archived", "foreign", "missing", "tracking"} {
			t.Run(side+"/"+fault, func(t *testing.T) {
				f := newTransferFixture(t)
				input := f.input
				id, field := input.SourceAccountID, "sourceAccountId"
				if side == "destination" {
					id, field = input.DestinationAccountID, "destinationAccountId"
				}
				switch fault {
				case "range", "future range":
					balance := int64(math.MinInt64 + 5000)
					if side == "destination" {
						balance = math.MaxInt64 - 5000
					}
					if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, id, balance); err != nil {
						t.Fatal(err)
					}
					field = "amountMinor"
					if fault == "future range" {
						input.OccurredAt = f.now.Add(4 * time.Minute)
					}
				case "archived":
					if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE id=$1`, id); err != nil {
						t.Fatal(err)
					}
				case "foreign":
					other := insertLedgerUser(t, f.migrator, "transfer_foreign")
					if _, err := f.migrator.Exec(`UPDATE accounts SET user_id=$2 WHERE id=$1`, id, other); err != nil {
						t.Fatal(err)
					}
				case "missing":
					if side == "source" {
						input.SourceAccountID = "00000000-0000-4000-8000-000000000999"
					} else {
						input.DestinationAccountID = "00000000-0000-4000-8000-000000000999"
					}
				case "tracking":
					if _, err := f.migrator.Exec(`UPDATE accounts SET tracking_start_date='2026-09-29' WHERE id=$1`, id); err != nil {
						t.Fatal(err)
					}
					field = "occurredAt"
				}
				result, err := f.transfers.CreateTransfer(context.Background(), f.owner, "transfer-validation-12345", input)
				var validation *application.ValidationError
				if !errors.As(err, &validation) || len(validation.FieldErrors[field]) == 0 || result.ID != "" {
					t.Fatalf("result=%#v err=%v field=%s", result, err, field)
				}
				assertTableCount(t, f.migrator, "transactions", 0)
				assertTableCount(t, f.migrator, "idempotency_records", 0)
				if fault == "range" || fault == "future range" {
					balance := int64(100000)
					if side == "destination" {
						balance = 200000
					}
					if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, id, balance); err != nil {
						t.Fatal(err)
					}
					if _, err := f.transfers.CreateTransfer(context.Background(), f.owner, "transfer-validation-12345", input); err != nil {
						t.Fatalf("range retry=%v", err)
					}
					assertTableCount(t, f.migrator, "transactions", 1)
					assertTableCount(t, f.migrator, "idempotency_records", 1)
				}
			})
		}
	}
}

func TestTransferEditRetainsOriginalArchivedSetAcrossRolesAndRejectsNewArchives(t *testing.T) {
	f := newTransferFixture(t)
	ctx := context.Background()
	created, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-archive-original", f.input)
	if err != nil {
		t.Fatal(err)
	}
	repo := ledgerpostgres.NewRepository(f.runtime)
	newAccount, err := application.NewAccountService(repo, repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Archived new", AccountType: "bank", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE user_id=$1`, f.owner); err != nil {
		t.Fatal(err)
	}
	swapped := application.UpdateTransactionInput{Type: "transfer", SourceAccountID: f.input.DestinationAccountID, DestinationAccountID: f.input.SourceAccountID, AmountMinor: 15000, OccurredAt: f.now, Version: 1}
	updated, err := f.edits.UpdateTransaction(ctx, f.owner, created.ID, swapped)
	if err != nil || updated.Version != 2 || !updated.SourceAccountArchived || !updated.DestinationAccountArchived {
		t.Fatalf("swap=%#v err=%v", updated, err)
	}
	for _, side := range []string{"source", "destination"} {
		input := swapped
		input.Version = 2
		field := "sourceAccountId"
		if side == "source" {
			input.SourceAccountID = newAccount.ID
		} else {
			input.DestinationAccountID = newAccount.ID
			field = "destinationAccountId"
		}
		_, err := f.edits.UpdateTransaction(ctx, f.owner, created.ID, input)
		var validation *application.ValidationError
		if !errors.As(err, &validation) || len(validation.FieldErrors[field]) == 0 {
			t.Fatalf("new archived %s=%v", side, err)
		}
	}
	replay, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-archive-original", f.input)
	if err != nil || replay != created {
		t.Fatalf("archived replay=%#v err=%v", replay, err)
	}
	var sourceBalance, destinationBalance int64
	if err := f.migrator.Get(&sourceBalance, `SELECT opening_balance_minor + COALESCE((SELECT SUM(CASE WHEN destination_account_id=$1 THEN amount_minor ELSE -amount_minor END) FROM transactions WHERE user_id=$2 AND (source_account_id=$1 OR destination_account_id=$1) AND deleted_at IS NULL),0) FROM accounts WHERE id=$1`, f.input.SourceAccountID, f.owner); err != nil {
		t.Fatal(err)
	}
	if err := f.migrator.Get(&destinationBalance, `SELECT opening_balance_minor + COALESCE((SELECT SUM(CASE WHEN destination_account_id=$1 THEN amount_minor ELSE -amount_minor END) FROM transactions WHERE user_id=$2 AND (source_account_id=$1 OR destination_account_id=$1) AND deleted_at IS NULL),0) FROM accounts WHERE id=$1`, f.input.DestinationAccountID, f.owner); err != nil {
		t.Fatal(err)
	}
	if sourceBalance != 115000 || destinationBalance != 185000 {
		t.Fatalf("archived balances=%d,%d", sourceBalance, destinationBalance)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
}

func TestTransferEditDetectsReferenceAndVersionChangesAfterLockWait(t *testing.T) {
	for _, change := range []string{"version", "destination", "category"} {
		t.Run(change, func(t *testing.T) {
			f := newTransferFixture(t)
			ctx := incomeContext(t)
			created, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-stale-original-123", f.input)
			if err != nil {
				t.Fatal(err)
			}
			repo := ledgerpostgres.NewRepository(f.runtime)
			third, err := application.NewAccountService(repo, repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Third", AccountType: "cash", TrackingStartDate: "2026-09-28"})
			if err != nil {
				t.Fatal(err)
			}
			blocker, err := f.runtime.BeginTxx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE user_id=$1 ORDER BY id FOR UPDATE`, f.owner); err != nil {
				t.Fatal(err)
			}
			input := application.UpdateTransactionInput{Type: "transfer", SourceAccountID: f.input.SourceAccountID, DestinationAccountID: f.input.DestinationAccountID, AmountMinor: 15000, OccurredAt: f.now, Version: 1}
			out := make(chan error, 1)
			go func() { _, err := f.edits.UpdateTransaction(ctx, f.owner, created.ID, input); out <- err }()
			waitForIncomeLock(t, f.migrator, "accounts")
			switch change {
			case "version":
				_, err = blocker.ExecContext(ctx, `UPDATE transactions SET version=version+1 WHERE id=$1`, created.ID)
			case "destination":
				_, err = blocker.ExecContext(ctx, `UPDATE transactions SET destination_account_id=$2 WHERE id=$1`, created.ID, third.ID)
			case "category":
				_, err = blocker.ExecContext(ctx, `UPDATE transactions SET type='expense',destination_account_id=NULL,category_id=$2 WHERE id=$1`, created.ID, f.expenseCategory)
			}
			if err != nil {
				t.Fatal(err)
			}
			if err := blocker.Commit(); err != nil {
				t.Fatal(err)
			}
			select {
			case err := <-out:
				var conflict *application.TransactionConflictError
				if !errors.As(err, &conflict) || conflict.Current.ID != created.ID {
					t.Fatalf("fresh conflict=%v", err)
				}
				if conflict.Current.AmountMinor != 10000 {
					t.Fatalf("partial update=%#v", conflict.Current)
				}
			case <-ctx.Done():
				t.Fatal("stale Transfer edit did not finish")
			}
			assertTableCount(t, f.migrator, "transactions", 1)
		})
	}
}

func TestTransferCreateSerializesWithCategorizedCreateAndTransferMutations(t *testing.T) {
	for _, mutation := range []string{"income", "expense", "edit", "delete", "undo"} {
		t.Run(mutation, func(t *testing.T) {
			f := newTransferFixture(t)
			ctx := incomeContext(t)
			first, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-mixed-original-123", f.input)
			if err != nil {
				t.Fatal(err)
			}
			repo := ledgerpostgres.NewRepository(f.runtime)
			lifecycle := application.NewTransactionLifecycleService(repo, ledgertoken.UndoGenerator{})
			var deleted application.DeleteTransactionResult
			if mutation == "undo" {
				deleted, err = lifecycle.DeleteTransaction(ctx, f.owner, first.ID, 1)
				if err != nil {
					t.Fatal(err)
				}
			}
			inserted, release := make(chan struct{}), make(chan struct{})
			var once sync.Once
			t.Cleanup(func() { once.Do(func() { close(release) }) })
			leader := application.NewTransferService(&observedTransferUOW{base: repo, afterInsert: func() error {
				close(inserted)
				select {
				case <-release:
					return nil
				case <-ctx.Done():
					return ctx.Err()
				}
			}}, func() time.Time { return f.now })
			opposite := f.input
			opposite.SourceAccountID, opposite.DestinationAccountID, opposite.AmountMinor = f.input.DestinationAccountID, f.input.SourceAccountID, 4000
			created := startTransfer(ctx, leader, f.owner, "transfer-mixed-opposite-123", opposite)
			select {
			case <-inserted:
			case <-ctx.Done():
				t.Fatal("create did not reach insert")
			}
			out := make(chan error, 1)
			go func() {
				var err error
				switch mutation {
				case "income":
					_, err = f.service.CreateIncome(ctx, f.owner, "transfer-mixed-income-123", application.CreateIncomeInput{DestinationAccountID: f.input.SourceAccountID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 5000, OccurredAt: f.now})
				case "expense":
					_, err = application.NewExpenseService(repo, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "transfer-mixed-expense-123", application.CreateExpenseInput{SourceAccountID: f.input.DestinationAccountID, CategoryID: f.expenseCategory, AmountMinor: 4000, OccurredAt: f.now})
				case "edit":
					_, err = f.edits.UpdateTransaction(ctx, f.owner, first.ID, application.UpdateTransactionInput{Type: "transfer", SourceAccountID: f.input.SourceAccountID, DestinationAccountID: f.input.DestinationAccountID, AmountMinor: 15000, OccurredAt: f.now, Version: 1})
				case "delete":
					_, err = lifecycle.DeleteTransaction(ctx, f.owner, first.ID, 1)
				case "undo":
					_, err = lifecycle.UndoTransaction(ctx, f.owner, deleted.UndoToken)
				}
				out <- err
			}()
			waitForIncomeLock(t, f.migrator, "accounts")
			once.Do(func() { close(release) })
			if result := receiveTransfer(t, created); result.err != nil {
				t.Fatal(result.err)
			}
			select {
			case err := <-out:
				if err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal("mixed mutation did not finish")
			}
			switch mutation {
			case "income":
				assertTransferBalances(t, f, 99000, 206000)
			case "expense":
				assertTransferBalances(t, f, 94000, 202000)
			case "edit":
				assertTransferBalances(t, f, 89000, 211000)
			case "delete":
				assertTransferBalances(t, f, 104000, 196000)
			case "undo":
				assertTransferBalances(t, f, 94000, 206000)
			}
			rows := 2
			if mutation == "income" || mutation == "expense" {
				rows = 3
			}
			assertTableCount(t, f.migrator, "transactions", rows)
		})
	}
}

func TestTransferEditMovesBothAccountsAndValidatesOldFutureBalances(t *testing.T) {
	for _, oldFutureOverflow := range []bool{false, true} {
		t.Run(fmt.Sprint("old_future_overflow=", oldFutureOverflow), func(t *testing.T) {
			f := newTransferFixture(t)
			ctx := context.Background()
			repo := ledgerpostgres.NewRepository(f.runtime)
			if oldFutureOverflow {
				if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.DestinationAccountID, int64(math.MinInt64+10000)); err != nil {
					t.Fatal(err)
				}
			}
			created, err := f.transfers.CreateTransfer(ctx, f.owner, "transfer-move-original-123", f.input)
			if err != nil {
				t.Fatal(err)
			}
			if oldFutureOverflow {
				_, err := application.NewExpenseService(repo, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "transfer-old-future-expense", application.CreateExpenseInput{SourceAccountID: f.input.DestinationAccountID, CategoryID: f.expenseCategory, AmountMinor: 15000, OccurredAt: f.now.Add(4 * time.Minute)})
				if err != nil {
					t.Fatal(err)
				}
			}
			accounts := application.NewAccountService(repo, repo)
			c, err := accounts.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "New source", AccountType: "cash", TrackingStartDate: "2026-09-28"})
			if err != nil {
				t.Fatal(err)
			}
			d, err := accounts.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "New destination", AccountType: "bank", TrackingStartDate: "2026-09-28"})
			if err != nil {
				t.Fatal(err)
			}
			result, err := f.edits.UpdateTransaction(ctx, f.owner, created.ID, application.UpdateTransactionInput{Type: "transfer", SourceAccountID: c.ID, DestinationAccountID: d.ID, AmountMinor: 15000, OccurredAt: f.now, Version: 1})
			if oldFutureOverflow {
				var validation *application.ValidationError
				if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 {
					t.Fatalf("old future range=%v", err)
				}
				current, err := f.edits.ReadTransaction(ctx, f.owner, created.ID)
				if err != nil || current.Version != 1 || current.DestinationAccountID == nil || *current.DestinationAccountID != f.input.DestinationAccountID {
					t.Fatalf("rollback=%#v err=%v", current, err)
				}
				return
			}
			if err != nil || result.Version != 2 || result.ID != created.ID {
				t.Fatalf("move=%#v err=%v", result, err)
			}
			read, err := accounts.ListActiveAccounts(ctx, f.owner)
			if err != nil {
				t.Fatal(err)
			}
			wants := map[string]int64{f.input.SourceAccountID: 100000, f.input.DestinationAccountID: 200000, c.ID: -15000, d.ID: 15000}
			if len(read) != 4 {
				t.Fatalf("moved accounts=%#v", read)
			}
			for _, a := range read {
				if a.BalanceMinor != wants[a.ID] || !a.HasBeenUsed {
					t.Fatalf("account=%#v want=%d", a, wants[a.ID])
				}
			}
			assertTableCount(t, f.migrator, "transactions", 1)
		})
	}
}

func TestTransferCreateUsesDestinationStateAfterWaitingForLocks(t *testing.T) {
	for _, change := range []string{"archived", "tracking"} {
		t.Run(change, func(t *testing.T) {
			f := newTransferFixture(t)
			ctx := incomeContext(t)
			blocker, err := f.migrator.BeginTxx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE user_id=$1 ORDER BY id FOR UPDATE`, f.owner); err != nil {
				t.Fatal(err)
			}
			out := startTransfer(ctx, f.transfers, f.owner, "transfer-fresh-reference-123", f.input)
			waitForIncomeLock(t, f.migrator, "accounts")
			field := "destinationAccountId"
			if change == "archived" {
				_, err = blocker.ExecContext(ctx, `UPDATE accounts SET archived_at=now() WHERE id=$1`, f.input.DestinationAccountID)
			} else {
				_, err = blocker.ExecContext(ctx, `UPDATE accounts SET tracking_start_date='2026-09-29' WHERE id=$1`, f.input.DestinationAccountID)
				field = "occurredAt"
			}
			if err != nil {
				t.Fatal(err)
			}
			if err := blocker.Commit(); err != nil {
				t.Fatal(err)
			}
			result := receiveTransfer(t, out)
			var validation *application.ValidationError
			if !errors.As(result.err, &validation) || len(validation.FieldErrors[field]) == 0 {
				t.Fatalf("fresh destination=%v field=%s", result.err, field)
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 0)
		})
	}
}
