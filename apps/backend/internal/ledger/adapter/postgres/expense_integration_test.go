package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
	"github.com/jmoiron/sqlx"
)

type expenseFixture struct {
	migrator, runtime *sqlx.DB
	service           *application.ExpenseService
	owner             string
	input             application.CreateExpenseInput
	now               time.Time
}

func newExpenseFixture(t *testing.T) expenseFixture {
	t.Helper()
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "expense_owner")
	repo := ledgerpostgres.NewRepository(runtime)
	account, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{Name: "Cash", AccountType: "cash", OpeningBalanceMinor: -1000, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, owner); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	return expenseFixture{migrator: migrator, runtime: runtime, service: application.NewExpenseService(repo, func() time.Time { return now }), owner: owner, now: now,
		input: application.CreateExpenseInput{SourceAccountID: account.ID, CategoryID: category, AmountMinor: 100, Note: " Cafe\u0301 ", OccurredAt: now}}
}

func TestExpenseRepositoryCommitsCompleteMutationAndReplay(t *testing.T) {
	f := newExpenseFixture(t)
	result, err := f.service.CreateExpense(context.Background(), f.owner, "intent-0123456789", f.input)
	if err != nil {
		t.Fatal(err)
	}
	if result.ID == "" || result.Version != 1 {
		t.Fatalf("result=%#v", result)
	}
	var complete bool
	if err := f.migrator.Get(&complete, `SELECT t.type='expense' AND t.amount_minor=100 AND t.note='Café' AND t.destination_account_id IS NULL
  AND t.occurred_at=$2 AND t.version=1 AND a.first_used_at IS NOT NULL AND c.first_used_at IS NOT NULL
  AND i.resource_id=t.id AND i.response_metadata->>'id'=t.id::text AND (i.response_metadata->>'version')::integer=1
  AND octet_length(i.request_hash)=32 AND i.expires_at>=i.created_at+interval '24 hours'
  FROM transactions t JOIN accounts a ON a.id=t.source_account_id JOIN categories c ON c.id=t.category_id
  JOIN idempotency_records i ON i.user_id=t.user_id AND i.operation='create_expense' WHERE t.id=$1`, result.ID, f.now); err != nil || !complete {
		t.Fatalf("complete=%v err=%v", complete, err)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
}

type expenseOutcome struct {
	result application.ExpenseResult
	err    error
}

func startExpense(ctx context.Context, service *application.ExpenseService, owner, key string, input application.CreateExpenseInput) <-chan expenseOutcome {
	result := make(chan expenseOutcome, 1)
	go func() { v, err := service.CreateExpense(ctx, owner, key, input); result <- expenseOutcome{v, err} }()
	return result
}
func receiveExpense(t *testing.T, result <-chan expenseOutcome) expenseOutcome {
	t.Helper()
	select {
	case outcome := <-result:
		return outcome
	case <-time.After(10 * time.Second):
		t.Fatal("Expense request did not finish")
		return expenseOutcome{}
	}
}
func expenseContext(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	return ctx
}
func waitForExpenseLock(t *testing.T, db *sqlx.DB, table string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting bool
		err := db.Get(&waiting, `SELECT EXISTS (SELECT 1 FROM pg_locks waiting JOIN pg_locks target ON target.pid=waiting.pid
   WHERE NOT waiting.granted AND target.relation=$1::regclass)`, table)
		if err != nil {
			t.Fatal(err)
		}
		if waiting {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("request never waited on %s", table)
}

type observedExpenseUOW struct {
	base          application.ExpenseUnitOfWork
	afterClaim    func(bool) error
	afterInsert   func() error
	afterMarkers  func() error
	afterComplete func() error
}

func (o *observedExpenseUOW) WithinExpenseTransaction(ctx context.Context, fn func(application.ExpenseTransaction) (bool, error)) error {
	return o.base.WithinExpenseTransaction(ctx, func(tx application.ExpenseTransaction) (bool, error) {
		return fn(&observedExpenseTx{ExpenseTransaction: tx, observer: o})
	})
}

type observedExpenseTx struct {
	application.ExpenseTransaction
	observer *observedExpenseUOW
}

func (t *observedExpenseTx) Claim(ctx context.Context, r idempotency.Request) (bool, error) {
	claimed, err := t.ExpenseTransaction.Claim(ctx, r)
	if err == nil && t.observer.afterClaim != nil {
		err = t.observer.afterClaim(claimed)
	}
	return claimed, err
}
func (t *observedExpenseTx) InsertExpense(ctx context.Context, v domain.Transaction) error {
	if err := t.ExpenseTransaction.InsertExpense(ctx, v); err != nil {
		return err
	}
	if t.observer.afterInsert != nil {
		return t.observer.afterInsert()
	}
	return nil
}
func (t *observedExpenseTx) MarkExpenseReferencesUsed(ctx context.Context, v domain.Transaction) error {
	if err := t.ExpenseTransaction.MarkExpenseReferencesUsed(ctx, v); err != nil {
		return err
	}
	if t.observer.afterMarkers != nil {
		return t.observer.afterMarkers()
	}
	return nil
}
func (t *observedExpenseTx) Complete(ctx context.Context, r idempotency.Request, record idempotency.Record) error {
	if err := t.ExpenseTransaction.Complete(ctx, r, record); err != nil {
		return err
	}
	if t.observer.afterComplete != nil {
		return t.observer.afterComplete()
	}
	return nil
}

func TestExpenseRepositoryConcurrentSameKeyWaitsAndReplaysOrConflicts(t *testing.T) {
	for _, different := range []bool{false, true} {
		t.Run(fmt.Sprint("different_payload=", different), func(t *testing.T) {
			f := newExpenseFixture(t)
			ctx := expenseContext(t)
			claimed, release := make(chan struct{}), make(chan struct{})
			released := false
			t.Cleanup(func() {
				if !released {
					close(release)
				}
			})
			leader := application.NewExpenseService(&observedExpenseUOW{base: ledgerpostgres.NewRepository(f.runtime), afterClaim: func(owner bool) error {
				if !owner {
					return errors.New("leader did not claim")
				}
				close(claimed)
				select {
				case <-release:
					return nil
				case <-ctx.Done():
					return ctx.Err()
				}
			}}, func() time.Time { return f.now })
			first := startExpense(ctx, leader, f.owner, "intent-0123456789", f.input)
			select {
			case <-claimed:
			case <-ctx.Done():
				t.Fatal("claim not acquired")
			}
			input := f.input
			if different {
				input.AmountMinor++
			}
			second := startExpense(ctx, f.service, f.owner, "intent-0123456789", input)
			waitForExpenseLock(t, f.migrator, "idempotency_records")
			assertTableCount(t, f.migrator, "transactions", 0)
			close(release)
			released = true
			a, b := receiveExpense(t, first), receiveExpense(t, second)
			if a.err != nil {
				t.Fatal(a.err)
			}
			if different {
				if !errors.Is(b.err, application.ErrIdempotencyConflict) || b.result != (application.ExpenseResult{}) {
					t.Fatalf("conflict=%#v", b)
				}
			} else if b.err != nil || b.result != a.result {
				t.Fatalf("first=%#v replay=%#v", a, b)
			}
			assertTableCount(t, f.migrator, "transactions", 1)
			assertTableCount(t, f.migrator, "idempotency_records", 1)
		})
	}
}

func assertNoExpenseWrites(t *testing.T, f expenseFixture) {
	t.Helper()
	assertTableCount(t, f.migrator, "transactions", 0)
	assertTableCount(t, f.migrator, "idempotency_records", 0)
	var unchanged bool
	if err := f.migrator.Get(&unchanged, `SELECT a.first_used_at IS NULL AND c.first_used_at IS NULL FROM accounts a,categories c WHERE a.id=$1 AND c.id=$2`, f.input.SourceAccountID, f.input.CategoryID); err != nil || !unchanged {
		t.Fatalf("usage unchanged=%v err=%v", unchanged, err)
	}
}

func TestExpenseRepositoryRollbackAllowsWaitingRequestToTakeOver(t *testing.T) {
	f := newExpenseFixture(t)
	ctx := expenseContext(t)
	fault := errors.New("failure after markers")
	mutated, release := make(chan struct{}), make(chan struct{})
	released := false
	t.Cleanup(func() {
		if !released {
			close(release)
		}
	})
	leader := application.NewExpenseService(&observedExpenseUOW{base: ledgerpostgres.NewRepository(f.runtime), afterMarkers: func() error {
		close(mutated)
		select {
		case <-release:
			return fault
		case <-ctx.Done():
			return ctx.Err()
		}
	}}, func() time.Time { return f.now })
	first := startExpense(ctx, leader, f.owner, "intent-0123456789", f.input)
	select {
	case <-mutated:
	case <-ctx.Done():
		t.Fatal("mutation did not reach markers")
	}
	second := startExpense(ctx, f.service, f.owner, "intent-0123456789", f.input)
	waitForExpenseLock(t, f.migrator, "idempotency_records")
	assertNoExpenseWrites(t, f)
	close(release)
	released = true
	a, b := receiveExpense(t, first), receiveExpense(t, second)
	if !errors.Is(a.err, fault) || a.result != (application.ExpenseResult{}) || b.err != nil || b.result.ID == "" {
		t.Fatalf("owner=%#v takeover=%#v", a, b)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
}

func TestExpenseRepositoryFailuresRollbackEveryWrite(t *testing.T) {
	for _, stage := range []string{"insert", "markers", "complete", "commit"} {
		t.Run(stage, func(t *testing.T) {
			f := newExpenseFixture(t)
			fault := errors.New("injected mutation failure")
			observer := &observedExpenseUOW{base: ledgerpostgres.NewRepository(f.runtime)}
			switch stage {
			case "insert":
				observer.afterInsert = func() error { return fault }
			case "markers":
				observer.afterMarkers = func() error { return fault }
			case "complete":
				observer.afterComplete = func() error { return fault }
			case "commit":
				// A fixture-only deferred trigger fails during Commit after all callback writes.
				if _, err := f.migrator.Exec(`CREATE FUNCTION fail_expense_commit() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION 'fixture commit failure'; END $$;
     CREATE CONSTRAINT TRIGGER fail_expense_commit AFTER INSERT ON transactions
     DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_expense_commit()`); err != nil {
					t.Fatal(err)
				}
			}
			result, err := application.NewExpenseService(observer, func() time.Time { return f.now }).CreateExpense(expenseContext(t), f.owner, "intent-0123456789", f.input)
			if err == nil || result != (application.ExpenseResult{}) {
				t.Fatalf("result=%#v err=%v", result, err)
			}
			if stage != "commit" && !errors.Is(err, fault) {
				t.Fatalf("error=%v", err)
			}
			if stage == "commit" && err.Error() != "expense commit failed" {
				t.Fatalf("commit error exposed internals: %v", err)
			}
			assertNoExpenseWrites(t, f)
		})
	}
}

func TestExpenseRepositoryConcurrentDifferentKeysAndOneTimeMarkers(t *testing.T) {
	f := newExpenseFixture(t)
	ctx := expenseContext(t)
	gate := make(chan struct{})
	results := make(chan expenseOutcome, 8)
	for index := range 8 {
		go func() {
			<-gate
			v, err := f.service.CreateExpense(ctx, f.owner, fmt.Sprintf("intent-0123456789-%d", index), f.input)
			results <- expenseOutcome{v, err}
		}()
	}
	close(gate)
	ids := make(map[string]bool)
	for range 8 {
		outcome := receiveExpense(t, results)
		if outcome.err != nil || ids[outcome.result.ID] || outcome.result.ID == "" {
			t.Fatalf("outcome=%#v duplicate=%v", outcome, ids[outcome.result.ID])
		}
		ids[outcome.result.ID] = true
	}
	assertTableCount(t, f.migrator, "transactions", 8)
	assertTableCount(t, f.migrator, "idempotency_records", 8)
	var firstAccount, firstCategory time.Time
	if err := f.migrator.QueryRow(`SELECT a.first_used_at,c.first_used_at FROM accounts a,categories c WHERE a.id=$1 AND c.id=$2`, f.input.SourceAccountID, f.input.CategoryID).Scan(&firstAccount, &firstCategory); err != nil {
		t.Fatal(err)
	}
	input := f.input
	input.Note = " \t\n"
	input.AmountMinor = 99999999999999
	result, err := f.service.CreateExpense(ctx, f.owner, "intent-another-0123456789", input)
	if err != nil {
		t.Fatal(err)
	}
	var preserved bool
	if err := f.migrator.Get(&preserved, `SELECT a.first_used_at=$2 AND c.first_used_at=$3 AND t.note IS NULL AND t.amount_minor=99999999999999
  FROM transactions t JOIN accounts a ON a.id=t.source_account_id JOIN categories c ON c.id=t.category_id WHERE t.id=$1`, result.ID, firstAccount, firstCategory); err != nil || !preserved {
		t.Fatalf("preserved=%v err=%v", preserved, err)
	}
}

func TestExpenseRepositoryReplayUsesStoredResultDespiteLockedArchivedReferences(t *testing.T) {
	f := newExpenseFixture(t)
	ctx := expenseContext(t)
	result, err := f.service.CreateExpense(ctx, f.owner, "intent-0123456789", f.input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE id=$1`, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	lock, err := f.migrator.Beginx()
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Rollback()
	if _, err := lock.Exec(`SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	if _, err := lock.Exec(`SELECT id FROM categories WHERE id=$1 FOR UPDATE`, f.input.CategoryID); err != nil {
		t.Fatal(err)
	}
	input := f.input
	input.Note = "Café"
	input.OccurredAt = f.now.In(time.FixedZone("Bangkok", 7*3600))
	input.SourceAccountID = strings.ToUpper(input.SourceAccountID)
	input.CategoryID = strings.ToUpper(input.CategoryID)
	again, err := f.service.CreateExpense(ctx, strings.ToUpper(f.owner), "intent-0123456789", input)
	if err != nil || again != result {
		t.Fatalf("replay=%#v err=%v", again, err)
	}
	input.AmountMinor++
	_, err = f.service.CreateExpense(ctx, f.owner, "intent-0123456789", input)
	if !errors.Is(err, application.ErrIdempotencyConflict) {
		t.Fatalf("conflict=%v", err)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
}

func TestExpenseRepositoryValidatesStateCommittedWhileWaitingForLocks(t *testing.T) {
	for _, scenario := range []string{"tracking date", "archived account", "archived category"} {
		t.Run(scenario, func(t *testing.T) {
			f := newExpenseFixture(t)
			ctx := expenseContext(t)
			change, err := f.migrator.Beginx()
			if err != nil {
				t.Fatal(err)
			}
			defer change.Rollback()
			table := "accounts"
			switch scenario {
			case "tracking date":
				_, err = change.Exec(`UPDATE accounts SET tracking_start_date='2026-09-29',version=version+1 WHERE id=$1`, f.input.SourceAccountID)
			case "archived account":
				_, err = change.Exec(`UPDATE accounts SET archived_at=now(),version=version+1 WHERE id=$1`, f.input.SourceAccountID)
			case "archived category":
				table = "categories"
				_, err = change.Exec(`UPDATE categories SET archived_at=now(),version=version+1 WHERE id=$1`, f.input.CategoryID)
			}
			if err != nil {
				t.Fatal(err)
			}
			request := startExpense(ctx, f.service, f.owner, "intent-0123456789", f.input)
			waitForExpenseLock(t, f.migrator, table)
			if err := change.Commit(); err != nil {
				t.Fatal(err)
			}
			outcome := receiveExpense(t, request)
			if outcome.err == nil || outcome.result != (application.ExpenseResult{}) {
				t.Fatalf("outcome=%#v", outcome)
			}
			switch scenario {
			case "tracking date":
				var validation *application.ValidationError
				if !errors.As(outcome.err, &validation) || len(validation.FieldErrors["occurredAt"]) == 0 {
					t.Fatalf("validation=%v", outcome.err)
				}
			case "archived account":
				if !errors.Is(outcome.err, application.ErrAccountNotFound) {
					t.Fatalf("account=%v", outcome.err)
				}
			case "archived category":
				if !errors.Is(outcome.err, application.ErrCategoryNotFound) {
					t.Fatalf("category=%v", outcome.err)
				}
			}
			assertNoExpenseWrites(t, f)
		})
	}
}

func TestExpenseRepositoryRejectsForeignWrongTypeAndInvalidTimeWithoutPartialWrites(t *testing.T) {
	f := newExpenseFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	other := insertLedgerUser(t, f.migrator, "other_expense_owner")
	otherAccount, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), other, application.CreateFirstAccountInput{Name: "Other", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var otherCategory, expenseCategory string
	if err := f.migrator.Get(&otherCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, other); err != nil {
		t.Fatal(err)
	}
	if err := f.migrator.Get(&expenseCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name   string
		change func(*application.CreateExpenseInput)
		want   error
	}{
		{"foreign account", func(i *application.CreateExpenseInput) { i.SourceAccountID = otherAccount.ID }, application.ErrAccountNotFound},
		{"foreign category", func(i *application.CreateExpenseInput) { i.CategoryID = otherCategory }, application.ErrCategoryNotFound},
		{"income category", func(i *application.CreateExpenseInput) { i.CategoryID = expenseCategory }, application.ErrCategoryNotFound},
		{"before tracking", func(i *application.CreateExpenseInput) {
			i.OccurredAt = time.Date(2026, 9, 27, 16, 59, 59, 0, time.UTC)
		}, nil},
		{"future time", func(i *application.CreateExpenseInput) { i.OccurredAt = f.now.Add(5*time.Minute + time.Nanosecond) }, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			input := f.input
			test.change(&input)
			_, err := f.service.CreateExpense(expenseContext(t), f.owner, "intent-0123456789", input)
			if err == nil || (test.want != nil && !errors.Is(err, test.want)) {
				t.Fatalf("error=%v", err)
			}
			assertNoExpenseWrites(t, f)
		})
	}
}

func TestExpenseRepositoryOverridesSessionIsolationForFreshReplaySnapshot(t *testing.T) {
	f := newExpenseFixture(t)
	ctx := expenseContext(t)
	f.runtime.SetMaxOpenConns(1)
	f.runtime.SetMaxIdleConns(1)
	if _, err := f.runtime.Exec(`SET default_transaction_isolation='repeatable read'`); err != nil {
		t.Fatal(err)
	}
	claimed, release := make(chan struct{}), make(chan struct{})
	released := false
	t.Cleanup(func() {
		if !released {
			close(release)
		}
	})
	leader := application.NewExpenseService(&observedExpenseUOW{base: ledgerpostgres.NewRepository(f.migrator), afterClaim: func(owner bool) error {
		if !owner {
			return errors.New("leader did not claim")
		}
		close(claimed)
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}}, func() time.Time { return f.now })
	first := startExpense(ctx, leader, f.owner, "intent-0123456789", f.input)
	select {
	case <-claimed:
	case <-ctx.Done():
		t.Fatal("claim not acquired")
	}
	second := startExpense(ctx, f.service, f.owner, "intent-0123456789", f.input)
	waitForExpenseLock(t, f.migrator, "idempotency_records")
	close(release)
	released = true
	a, b := receiveExpense(t, first), receiveExpense(t, second)
	if a.err != nil || b.err != nil || a.result != b.result {
		t.Fatalf("leader=%#v replay=%#v", a, b)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
}
