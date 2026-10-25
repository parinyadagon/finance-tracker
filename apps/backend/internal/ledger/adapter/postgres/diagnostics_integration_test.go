package postgres_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/idempotency"
	"github.com/jackc/pgx/v5"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestFIX07IncomeDriverCauseSurvivesRollback(t *testing.T) {
	f := newIncomeFixture(t)
	if _, err := f.migrator.Exec(`CREATE FUNCTION fix07_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='XX000', MESSAGE='NOTE_SECRET', DETAIL='AMOUNT_SECRET', HINT='TOKEN_SECRET'; END $$;
 CREATE TRIGGER fix07_fault BEFORE INSERT ON transactions FOR EACH ROW EXECUTE FUNCTION fix07_failure()`); err != nil {
		t.Fatal(err)
	}
	_, err := f.service.CreateIncome(context.Background(), f.owner, "fix07-intent-00001", f.input)
	var cause *pgconn.PgError
	if !errors.As(err, &cause) || cause.Code != "XX000" {
		t.Fatal("driver cause was lost")
	}
	assertTableCount(t, f.migrator, "transactions", 0)
	assertTableCount(t, f.migrator, "idempotency_records", 0)
	assertFIX07Diagnostic(t, err, "ledger.income_insert", "database", "XX000")
	if _, err := f.migrator.Exec(`DROP TRIGGER fix07_fault ON transactions`); err != nil {
		t.Fatal(err)
	}
	assertFIX07IncomeRetry(t, f, "fix07-intent-00001")
}

func assertFIX07Diagnostic(t *testing.T, err error, operation, category, code string) {
	t.Helper()
	if err == nil {
		t.Fatal("expected infrastructure failure")
	}
	if code != "" {
		var cause *pgconn.PgError
		if !errors.As(err, &cause) || cause.Code != code {
			t.Fatal("original PostgreSQL cause/code was lost")
		}
	}
	for _, format := range []string{"%s", "%v", "%+v", "%#v", "%q"} {
		if strings.Contains(fmt.Sprintf(format, err), "SECRET") {
			t.Fatal("driver or finance marker leaked through formatting")
		}
	}
	var logs bytes.Buffer
	slog.New(slog.NewJSONHandler(&logs, nil)).Error("probe", "diagnostic", diagnostics.Inspect(err, diagnostics.Unknown), "failure", err)
	if strings.Contains(logs.String(), "SECRET") {
		t.Fatal("driver or finance marker leaked through structured log")
	}
	var record map[string]any
	if err := json.Unmarshal(logs.Bytes(), &record); err != nil {
		t.Fatal(err)
	}
	diagnostic, ok := record["diagnostic"].(map[string]any)
	if !ok || len(diagnostic) != 2 || diagnostic["operation"] != operation || diagnostic["category"] != category {
		t.Fatalf("safe diagnostic = %v", diagnostic)
	}
	t.Logf("actual PostgreSQL diagnostic operation=%s category=%s originalCause=%t", operation, category, code != "")
}

func assertFIX07IncomeRetry(t *testing.T, f incomeFixture, key string) {
	t.Helper()
	result, err := f.service.CreateIncome(context.Background(), f.owner, key, f.input)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := f.service.CreateIncome(context.Background(), f.owner, key, f.input)
	if err != nil || replay != result {
		t.Fatal("same-key retry/replay changed")
	}
	changed := f.input
	changed.AmountMinor++
	if _, err := f.service.CreateIncome(context.Background(), f.owner, key, changed); !errors.Is(err, application.ErrIdempotencyConflict) {
		t.Fatal("changed payload no longer conflicts")
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
}

func TestFIX07DeferredCommitAndIdempotencyFaultsAreAtomic(t *testing.T) {
	for _, test := range []struct{ name, table, trigger, operation string }{
		{"deferred commit", "transactions", `CREATE CONSTRAINT TRIGGER fix07_fault AFTER INSERT ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "ledger.income_commit"},
		{"claim", "idempotency_records", `CREATE TRIGGER fix07_fault BEFORE INSERT ON idempotency_records FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "idempotency.claim"},
		{"complete", "idempotency_records", `CREATE TRIGGER fix07_fault BEFORE UPDATE ON idempotency_records FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "idempotency.complete"},
	} {
		t.Run(test.name, func(t *testing.T) {
			f := newIncomeFixture(t)
			if _, err := f.migrator.Exec(`CREATE FUNCTION fix07_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='XX000', MESSAGE='NOTE_SECRET', DETAIL='AMOUNT_SECRET', HINT='UNDO_TOKEN_SECRET', COLUMN='COLUMN_SECRET', CONSTRAINT='CONSTRAINT_SECRET'; END $$;` + test.trigger); err != nil {
				t.Fatal(err)
			}
			result, err := f.service.CreateIncome(context.Background(), f.owner, "fix07-retry-000001", f.input)
			if result != (application.IncomeResult{}) {
				t.Fatal("failure returned successful financial result")
			}
			assertFIX07Diagnostic(t, err, test.operation, "database", "XX000")
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 0)
			var markers int
			if err := f.migrator.Get(&markers, `SELECT (SELECT count(*) FROM accounts WHERE first_used_at IS NOT NULL)+(SELECT count(*) FROM categories WHERE first_used_at IS NOT NULL)`); err != nil || markers != 0 {
				t.Fatal("failed mutation committed reference markers")
			}
			if _, err := f.migrator.Exec(`DROP TRIGGER fix07_fault ON ` + test.table); err != nil {
				t.Fatal(err)
			}
			assertFIX07IncomeRetry(t, f, "fix07-retry-000001")
		})
	}
}

func TestFIX07BeginQueryAndCallbackBoundaries(t *testing.T) {
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err := repo.WithinIncomeTransaction(ctx, func(application.IncomeTransaction) (bool, error) {
		t.Fatal("canceled begin reached callback")
		return false, nil
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatal("begin cancellation cause was lost")
	}
	assertFIX07Diagnostic(t, err, "ledger.income_begin", "canceled", "")
	callback := errors.New("callback identity")
	if got := repo.WithinIncomeTransaction(context.Background(), func(application.IncomeTransaction) (bool, error) { return false, callback }); got != callback {
		t.Fatal("callback error was replaced")
	}
	if _, err := f.migrator.Exec(`ALTER TABLE accounts RENAME TO fix07_accounts`); err != nil {
		t.Fatal(err)
	}
	_, err = repo.ListActiveAccounts(context.Background(), domain.UserID(f.owner))
	assertFIX07Diagnostic(t, err, "ledger.active_account_query", "database", "42P01")
	err = ledgerpostgres.NewSchemaChecker(f.runtime).CheckSchema(context.Background())
	assertFIX07Diagnostic(t, err, "ledger.schema_query", "database", "42P01")
}

func TestFIX07IdempotencyReadUnavailableAndInvariants(t *testing.T) {
	f := newIncomeFixture(t)
	request := idempotency.Request{UserID: f.owner, Operation: "create_income", Key: "fix07-replay-000001", Hash: [32]byte{1}}
	store := idempotency.NewPostgresStore(f.runtime)
	_, err := store.Read(context.Background(), request)
	if !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("missing replay did not preserve ErrNoRows")
	}
	assertFIX07Diagnostic(t, err, "idempotency.replay_unavailable", "internal", "")
	resourceID := "00000000-0000-4000-8000-000000000001"
	err = store.Complete(context.Background(), request, idempotency.Record{ResourceID: &resourceID, Metadata: []byte(`{"id":"test"}`)})
	assertFIX07Diagnostic(t, err, "idempotency.complete_invariant", "internal", "")
	if errors.Unwrap(err) != nil {
		t.Fatal("count invariant invented a driver cause")
	}
	if _, err := f.migrator.Exec(`ALTER TABLE idempotency_records DROP CONSTRAINT idempotency_records_request_hash_check`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`INSERT INTO idempotency_records(user_id,operation,idempotency_key,request_hash,expires_at) VALUES ($1,'create_income','fix07-replay-000001','\x01',now()+interval '24 hours')`, f.owner); err != nil {
		t.Fatal(err)
	}
	_, err = store.Read(context.Background(), request)
	assertFIX07Diagnostic(t, err, "idempotency.replay_state", "internal", "")
	if errors.Unwrap(err) != nil {
		t.Fatal("stored hash invariant invented a driver cause")
	}
	if _, err := f.migrator.Exec(`ALTER TABLE idempotency_records RENAME TO fix07_records`); err != nil {
		t.Fatal(err)
	}
	_, err = store.Read(context.Background(), request)
	assertFIX07Diagnostic(t, err, "idempotency.read", "database", "42P01")
	err = idempotency.NewSchemaChecker(f.runtime).CheckSchema(context.Background())
	assertFIX07Diagnostic(t, err, "idempotency.schema_query", "database", "42P01")
}

func TestFIX07ReplayReadDriverFaultThenSameKeyRetry(t *testing.T) {
	f := newIncomeFixture(t)
	key := "fix07-read-retry-0001"
	result, err := f.service.CreateIncome(context.Background(), f.owner, key, f.input)
	if err != nil {
		t.Fatal(err)
	}
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := f.migrator.Exec(`REVOKE SELECT ON idempotency_records FROM ` + role); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`GRANT SELECT(user_id,operation,idempotency_key,request_hash,resource_id,created_at,expires_at) ON idempotency_records TO ` + role); err != nil {
		t.Fatal(err)
	}
	replay, err := f.service.CreateIncome(context.Background(), f.owner, key, f.input)
	if replay != (application.IncomeResult{}) {
		t.Fatal("read fault returned a replay result")
	}
	assertFIX07Diagnostic(t, err, "idempotency.read", "database", "42501")
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
	if _, err := f.migrator.Exec(`GRANT SELECT ON idempotency_records TO ` + role); err != nil {
		t.Fatal(err)
	}
	replay, err = f.service.CreateIncome(context.Background(), f.owner, key, f.input)
	if err != nil || replay != result {
		t.Fatal("read failure changed same-key retry/replay")
	}
	changed := f.input
	changed.AmountMinor++
	if _, err := f.service.CreateIncome(context.Background(), f.owner, key, changed); !errors.Is(err, application.ErrIdempotencyConflict) {
		t.Fatal("read failure changed conflict contract")
	}
}

func TestFIX07HeldAccountLockContextCauses(t *testing.T) {
	for _, canceled := range []bool{false, true} {
		name, category := "deadline", "timeout"
		if canceled {
			name, category = "cancel", "canceled"
		}
		t.Run(name, func(t *testing.T) {
			f := newIncomeFixture(t)
			blocker, err := f.migrator.BeginTxx(context.Background(), nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.Exec(`SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.input.DestinationAccountID); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			outcomes := make(chan error, 1)
			go func() {
				outcomes <- ledgerpostgres.NewRepository(f.runtime).WithinIncomeTransaction(ctx, func(tx application.IncomeTransaction) (bool, error) {
					_, err := tx.LockAccount(ctx, domain.UserID(f.owner), domain.AccountID(f.input.DestinationAccountID))
					return false, err
				})
			}()
			waitForIncomeLock(t, f.migrator, "accounts")
			if canceled {
				cancel()
			}
			select {
			case err := <-outcomes:
				cause := context.DeadlineExceeded
				if canceled {
					cause = context.Canceled
				}
				if !errors.Is(err, cause) {
					t.Fatal("held-lock context cause was lost")
				}
				assertFIX07Diagnostic(t, err, "ledger.account_lock", category, "")
			case <-time.After(3 * time.Second):
				t.Fatal("lock request did not finish")
			}
		})
	}
}

func TestFIX07ServerLockTimeoutAndQueryCancellation(t *testing.T) {
	for _, test := range []struct{ name, setup, code, category string }{
		{"lock timeout", `SET LOCAL lock_timeout='80ms'`, "55P03", "lock_unavailable"},
		{"statement timeout", `SET LOCAL statement_timeout='80ms'`, "57014", "query_canceled"},
		{"operator cancel", "", "57014", "query_canceled"},
	} {
		t.Run(test.name, func(t *testing.T) {
			f := newIncomeFixture(t)
			ctx := incomeContext(t)
			blocker, err := f.runtime.BeginTxx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			request := idempotency.Request{UserID: f.owner, Operation: "create_income", Key: "fix07-lock-00000001", Hash: [32]byte{1}}
			if claimed, err := idempotency.NewPostgresStore(blocker).Claim(ctx, request); err != nil || !claimed {
				t.Fatal("blocker did not claim")
			}
			waiter, err := f.runtime.BeginTxx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer waiter.Rollback()
			if test.setup != "" {
				if _, err := waiter.Exec(test.setup); err != nil {
					t.Fatal(err)
				}
			}
			var pid int
			if err := waiter.Get(&pid, `SELECT pg_backend_pid()`); err != nil {
				t.Fatal(err)
			}
			outcomes := make(chan error, 1)
			go func() { _, err := idempotency.NewPostgresStore(waiter).Claim(ctx, request); outcomes <- err }()
			if test.setup == "" {
				waitForIncomeLock(t, f.migrator, "idempotency_records")
				var canceled bool
				if err := f.runtime.Get(&canceled, `SELECT pg_cancel_backend($1)`, pid); err != nil || !canceled {
					t.Fatal("server cancellation failed")
				}
			}
			select {
			case err := <-outcomes:
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					t.Fatal("server-only cancellation acquired an invented context cause")
				}
				assertFIX07Diagnostic(t, err, "idempotency.claim", test.category, test.code)
			case <-ctx.Done():
				t.Fatal("server cancellation probe exceeded bound")
			}
		})
	}
}

func TestFIX07ActualIdempotencyDeadlockPreservesVictimCause(t *testing.T) {
	f := newIncomeFixture(t)
	ctx := incomeContext(t)
	a, err := f.runtime.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Rollback()
	b, err := f.runtime.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Rollback()
	first := idempotency.Request{UserID: f.owner, Operation: "create_income", Key: "fix07-deadlock-0001", Hash: [32]byte{1}}
	second := first
	second.Key = "fix07-deadlock-0002"
	sa, sb := idempotency.NewPostgresStore(a), idempotency.NewPostgresStore(b)
	if claimed, err := sa.Claim(ctx, first); err != nil || !claimed {
		t.Fatal("first claim failed")
	}
	if claimed, err := sb.Claim(ctx, second); err != nil || !claimed {
		t.Fatal("second claim failed")
	}
	type outcome struct {
		transactionA bool
		err          error
	}
	results := make(chan outcome, 2)
	survivorDelivered := make(chan struct{})
	deliver := func(transactionA bool, err error) {
		if err != nil {
			select {
			case <-survivorDelivered:
			case <-ctx.Done():
			}
		}
		results <- outcome{transactionA, err}
		if err == nil {
			close(survivorDelivered)
		}
	}
	go func() { _, err := sa.Claim(ctx, second); deliver(true, err) }()
	go func() { _, err := sb.Claim(ctx, first); deliver(false, err) }()
	victims, survivors := 0, 0
	for range 2 {
		select {
		case result := <-results:
			if result.err == nil {
				survivors++
				continue
			}
			victims++
			assertFIX07Diagnostic(t, result.err, "idempotency.claim", "deadlock", "40P01")
			if result.transactionA {
				_ = a.Rollback()
			} else {
				_ = b.Rollback()
			}
		case <-ctx.Done():
			t.Fatal("real deadlock outcomes did not both finish")
		}
	}
	if victims != 1 || survivors != 1 {
		t.Fatal("deadlock requires exactly one 40P01 victim and one successful survivor")
	}
	_ = a.Rollback()
	_ = b.Rollback()
	assertTableCount(t, f.migrator, "idempotency_records", 0)
}
