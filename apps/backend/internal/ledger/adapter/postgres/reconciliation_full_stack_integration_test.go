package postgres_test

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"reflect"
	"sync"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"
	"github.com/jmoiron/sqlx"
)

type heldReconciliationWriter struct {
	*ledgerpostgres.Repository
	reached chan struct{}
	release chan struct{}
	once    sync.Once
}

type reconciliationTestTokens struct{}

func (reconciliationTestTokens) NewUndoToken() (string, error) {
	var raw [32]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw[:]), nil
}

func (h *heldReconciliationWriter) hold(ctx context.Context) error {
	close(h.reached)
	select {
	case <-h.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (h *heldReconciliationWriter) unblock() { h.once.Do(func() { close(h.release) }) }

func (h *heldReconciliationWriter) WithinIncomeTransaction(ctx context.Context, fn func(application.IncomeTransaction) (bool, error)) error {
	return h.Repository.WithinIncomeTransaction(ctx, func(tx application.IncomeTransaction) (bool, error) {
		commit, err := fn(tx)
		if err == nil && commit {
			err = h.hold(ctx)
		}
		return commit, err
	})
}

func (h *heldReconciliationWriter) WithinTransferTransaction(ctx context.Context, fn func(application.TransferTransaction) (bool, error)) error {
	return h.Repository.WithinTransferTransaction(ctx, func(tx application.TransferTransaction) (bool, error) {
		commit, err := fn(tx)
		if err == nil && commit {
			err = h.hold(ctx)
		}
		return commit, err
	})
}

func (h *heldReconciliationWriter) WithinTransactionEdit(ctx context.Context, fn func(application.TransactionEditTransaction) error) error {
	return h.Repository.WithinTransactionEdit(ctx, func(tx application.TransactionEditTransaction) error {
		if err := fn(tx); err != nil {
			return err
		}
		return h.hold(ctx)
	})
}

func (h *heldReconciliationWriter) WithinTransactionLifecycle(ctx context.Context, fn func(application.TransactionLifecycleTransaction) error) error {
	return h.Repository.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
		if err := fn(tx); err != nil {
			return err
		}
		return h.hold(ctx)
	})
}

func (h *heldReconciliationWriter) WithinReconciliation(ctx context.Context, fn func(application.ReconciliationTransaction) (bool, error)) error {
	return h.Repository.WithinReconciliation(ctx, func(tx application.ReconciliationTransaction) (bool, error) {
		commit, err := fn(tx)
		if err == nil && commit {
			err = h.hold(ctx)
		}
		return commit, err
	})
}

func reconciliationActor(t *testing.T, f reconciliationFixture, actor string) (*ledgerpostgres.Repository, string) {
	t.Helper()
	var schema string
	if err := f.migrator.Get(&schema, `SELECT current_schema()`); err != nil {
		t.Fatal(err)
	}
	parsed, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("ft17c_%s_%d", actor, time.Now().UnixNano())
	query := parsed.Query()
	query.Set("search_path", schema)
	query.Set("application_name", name)
	parsed.RawQuery = query.Encode()
	db, err := platformpostgres.Open(parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	t.Cleanup(func() { db.Close() })
	return ledgerpostgres.NewRepository(db), name
}

func reconciliationActorPID(t *testing.T, db *sqlx.DB, name string) int {
	t.Helper()
	var pids []int
	if err := db.Select(&pids, `SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1`, name); err != nil || len(pids) != 1 {
		t.Fatalf("actor connection must be unique: count=%d err=%v", len(pids), err)
	}
	return pids[0]
}

func awaitReconciliationActorBlocked(t *testing.T, db *sqlx.DB, writer, reader int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var blocked bool
		if err := db.Get(&blocked, `SELECT $1::integer=ANY(pg_blocking_pids($2::integer))
 AND EXISTS(SELECT 1 FROM pg_locks WHERE pid=$2 AND NOT granted)
 AND EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND granted AND relation='accounts'::regclass)
 AND EXISTS(SELECT 1 FROM pg_locks WHERE pid=$2 AND granted AND relation='accounts'::regclass)
 AND EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid='accounts'::regclass AND n.nspname=current_schema())`, writer, reader); err != nil {
			t.Fatal(err)
		}
		if blocked {
			t.Logf("FT17C actor evidence writerPID=%d readerPID=%d schemaAccounts=true blocked=true ungranted=true", writer, reader)
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("reader never blocked on the writer actor")
}

func TestReconciliationFullStackWriterFirst(t *testing.T) {
	for _, kind := range []string{"income-create", "edit", "account-move", "transfer", "delete", "undo", "reconcile"} {
		t.Run(kind, func(t *testing.T) {
			f := newReconciliationFixture(t)
			ctx := incomeContext(t)
			base, effect := int64(-1000), int64(100)
			var id, token, other string
			lifecycle := application.NewTransactionLifecycleService(f.repo, reconciliationTestTokens{})
			if kind == "edit" || kind == "account-move" || kind == "delete" || kind == "undo" {
				row, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "ft17c-setup-0123456789", f.incomeFixture.input)
				if err != nil {
					t.Fatal(err)
				}
				id, base = row.ID, -900
				if kind == "undo" {
					deleted, err := lifecycle.DeleteTransaction(ctx, f.owner, id, 1)
					if err != nil {
						t.Fatal(err)
					}
					token, base = deleted.UndoToken, -1000
				}
			}
			if kind == "account-move" || kind == "transfer" {
				a, err := application.NewAccountService(f.repo, f.repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Other", AccountType: "bank", TrackingStartDate: "2026-09-28"})
				if err != nil {
					t.Fatal(err)
				}
				other, effect = a.ID, -100
			}
			if kind == "delete" {
				effect = -100
			}
			writerRepo, writerName := reconciliationActor(t, f, "writer")
			readerRepo, readerName := reconciliationActor(t, f, "reader")
			hold := &heldReconciliationWriter{Repository: writerRepo, reached: make(chan struct{}), release: make(chan struct{})}
			defer hold.unblock()
			writer := make(chan error, 1)
			go func() {
				var err error
				switch kind {
				case "income-create":
					_, err = application.NewIncomeService(hold, func() time.Time { return f.now }).CreateIncome(ctx, f.owner, "ft17c-writer-0123456789", f.incomeFixture.input)
				case "edit", "account-move":
					dest, amount := f.input.AccountID, int64(200)
					if kind == "account-move" {
						dest, amount = other, 100
					}
					_, err = application.NewTransactionEditService(hold, f.repo, func() time.Time { return f.now }).UpdateTransaction(ctx, f.owner, id, application.UpdateTransactionInput{Type: "income", DestinationAccountID: dest, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: amount, OccurredAt: f.now, Version: 1})
				case "transfer":
					_, err = application.NewTransferService(hold, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "ft17c-writer-0123456789", application.CreateTransferInput{SourceAccountID: f.input.AccountID, DestinationAccountID: other, AmountMinor: 100, OccurredAt: f.now})
				case "delete":
					_, err = application.NewTransactionLifecycleService(hold, reconciliationTestTokens{}).DeleteTransaction(ctx, f.owner, id, 1)
				case "undo":
					_, err = application.NewTransactionLifecycleService(hold, reconciliationTestTokens{}).UndoTransaction(ctx, f.owner, token)
				case "reconcile":
					input := f.input
					input.ActualBalanceMinor = -900
					_, err = application.NewReconciliationService(hold).Reconcile(ctx, f.owner, "ft17c-writer-0123456789", input)
				}
				writer <- err
			}()
			select {
			case <-hold.reached:
			case err := <-writer:
				t.Fatalf("writer failed before barrier: %v", err)
			case <-ctx.Done():
				t.Fatal("writer barrier timeout")
			}
			writerPID := reconciliationActorPID(t, f.migrator, writerName)
			f.input.ActualBalanceMinor = -1200
			reader := startReconciliation(ctx, application.NewReconciliationService(readerRepo), f.owner, "ft17c-reader-0123456789", f.input)
			var readerPID int
			deadline := time.Now().Add(5 * time.Second)
			for readerPID == 0 && time.Now().Before(deadline) {
				var pids []int
				if err := f.migrator.Select(&pids, `SELECT pid FROM pg_stat_activity WHERE application_name=$1`, readerName); err != nil {
					t.Fatal(err)
				}
				if len(pids) == 1 {
					readerPID = pids[0]
				} else {
					time.Sleep(5 * time.Millisecond)
				}
			}
			if readerPID == 0 || readerPID == writerPID {
				t.Fatal("distinct reader actor missing")
			}
			awaitReconciliationActorBlocked(t, f.migrator, writerPID, readerPID)
			hold.unblock()
			select {
			case err := <-writer:
				if err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal("writer did not commit")
			}
			out := receiveReconciliation(t, reader)
			if out.err != nil {
				t.Fatal(out.err)
			}
			snapshot := out.result.Snapshot()
			if snapshot.CalculatedBalanceMinor != base+effect || snapshot.DifferenceMinor != -1200-(base+effect) || reconcileBalance(t, f) != -1200 {
				t.Fatal("writer-first independent serial balance mismatch")
			}
			ref, created := out.result.Adjustment()
			if !created {
				t.Fatal("reader must create one adjustment")
			}
			var correct bool
			if err := f.migrator.Get(&correct, `SELECT type='adjustment' AND amount_minor=$2 AND source_account_id=$3 AND destination_account_id IS NULL AND category_id IS NULL AND version=1 FROM transactions WHERE id=$1`, ref.ID, -(snapshot.DifferenceMinor), f.input.AccountID); err != nil || !correct {
				t.Fatal("reader row shape mismatch", err)
			}
			if other != "" {
				var amount int64
				if err := f.migrator.Get(&amount, `SELECT COALESCE(SUM(amount_minor),0)::bigint FROM transactions WHERE user_id=$1 AND destination_account_id=$2 AND deleted_at IS NULL`, f.owner, other); err != nil || amount != 100 {
					t.Fatal("destination effect mismatch", err)
				}
			}
			if id != "" {
				version := 2
				if kind == "undo" {
					version = 3
				}
				if err := f.migrator.Get(&correct, `SELECT version=$2 AND (deleted_at IS NOT NULL)=$3 FROM transactions WHERE id=$1`, id, version, kind == "delete"); err != nil || !correct {
					t.Fatal("writer version/lifecycle mismatch", err)
				}
			}
			assertTableCount(t, f.migrator, "transactions", 2)
			assertTableCount(t, f.migrator, "idempotency_records", 2)
			if err := f.migrator.Get(&correct, `SELECT first_used_at IS NOT NULL AND version=1 FROM accounts WHERE id=$1`, f.input.AccountID); err != nil || !correct {
				t.Fatal("account marker/version mismatch", err)
			}
			if err := f.migrator.Get(&correct, `SELECT count(*)=1 FROM idempotency_records WHERE user_id=$1 AND operation='reconcile_account' AND idempotency_key='ft17c-reader-0123456789' AND resource_id=$2 AND response_metadata<>'{}'::jsonb`, f.owner, ref.ID); err != nil || !correct {
				t.Fatal("reader finalized claim mismatch", err)
			}
			t.Log("both terminal commits succeeded before independent serial row/version oracle")
		})
	}
}

func TestReconciliationFullStackFailureRetry(t *testing.T) {
	for _, kind := range []string{"created", "no-op"} {
		for _, stage := range []string{"query", "insert", "range", "marker", "finalize", "deferred-commit"} {
			if kind == "no-op" && (stage == "insert" || stage == "range" || stage == "marker") {
				continue
			}
			t.Run(kind+"/"+stage, func(t *testing.T) {
				f := newReconciliationFixture(t)
				if kind == "no-op" {
					f.input.ActualBalanceMinor = -1000
				}
				if stage == "deferred-commit" {
					table, event := "transactions", "INSERT"
					if kind == "no-op" {
						table, event = "idempotency_records", "UPDATE"
					}
					if _, err := f.migrator.Exec(`CREATE FUNCTION ft17c_fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic deferred commit fault'; END $$; CREATE CONSTRAINT TRIGGER ft17c_fail_commit AFTER ` + event + ` ON ` + table + ` DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ft17c_fail_commit()`); err != nil {
						t.Fatal(err)
					}
				}
				fault := &observedReconciliationUOW{base: f.repo, stage: stage}
				result, err := application.NewReconciliationService(fault).Reconcile(incomeContext(t), f.owner, "ft17c-retry-0123456789", f.input)
				if err == nil || result.Snapshot().AccountID != "" {
					t.Fatal("fault returned success")
				}
				assertTableCount(t, f.migrator, "transactions", 0)
				assertTableCount(t, f.migrator, "idempotency_records", 0)
				var unused bool
				if err := f.migrator.Get(&unused, `SELECT first_used_at IS NULL AND version=1 FROM accounts WHERE id=$1`, f.input.AccountID); err != nil || !unused {
					t.Fatal("fault left usage/version delta", err)
				}
				if stage == "deferred-commit" {
					table := "transactions"
					if kind == "no-op" {
						table = "idempotency_records"
					}
					if _, err := f.migrator.Exec(`DROP TRIGGER ft17c_fail_commit ON ` + table + `; DROP FUNCTION ft17c_fail_commit()`); err != nil {
						t.Fatal(err)
					}
					t.Log("actual PostgreSQL deferred-commit failure rolled back")
				} else {
					t.Log("controlled repository fault after successful SQL; real PostgreSQL rollback")
				}
				fault.stage = ""
				retry, err := application.NewReconciliationService(fault).Reconcile(incomeContext(t), f.owner, "ft17c-retry-0123456789", f.input)
				if err != nil {
					t.Fatal(err)
				}
				replay, err := f.service.Reconcile(incomeContext(t), f.owner, "ft17c-retry-0123456789", f.input)
				if err != nil || !reflect.DeepEqual(retry, replay) {
					t.Fatal("same-key/body retry or replay mismatch", err)
				}
				rows := 1
				if kind == "no-op" {
					rows = 0
				}
				assertTableCount(t, f.migrator, "transactions", rows)
				assertTableCount(t, f.migrator, "idempotency_records", 1)
				if reconcileBalance(t, f) != f.input.ActualBalanceMinor {
					t.Fatal("retry balance mismatch")
				}
			})
		}
	}
}

func TestReconciliationFullStackEveryInstantRange(t *testing.T) {
	for _, direction := range []int64{-1, 1} {
		for _, horizon := range []string{"historical", "accepted-future", "same-instant"} {
			t.Run(fmt.Sprintf("%d/%s", direction, horizon), func(t *testing.T) {
				f := newReconciliationFixture(t)
				bound := int64(math.MaxInt64)
				if direction < 0 {
					bound = math.MinInt64
				}
				opening := bound - direction*100
				if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.AccountID, opening); err != nil {
					t.Fatal(err)
				}
				firstAt, secondAt := f.now.Add(time.Second), f.now.Add(2*time.Second)
				if horizon == "accepted-future" {
					firstAt = time.Now().UTC().Add(4 * time.Minute)
					secondAt = firstAt.Add(time.Second)
				}
				if horizon == "same-instant" {
					secondAt = firstAt
				}
				var expenseCategory string
				if err := f.migrator.Get(&expenseCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner); err != nil {
					t.Fatal(err)
				}
				for index, at := range []time.Time{firstAt, secondAt} {
					positive := direction > 0
					if index == 1 {
						positive = !positive
					}
					kind, source, destination, category := "income", any(nil), any(f.input.AccountID), f.incomeFixture.input.CategoryID
					if !positive {
						kind, source, destination, category = "expense", f.input.AccountID, nil, expenseCategory
					}
					if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,occurred_at) VALUES(gen_random_uuid(),$1,$2,100,$3,$4,$5,$6)`, f.owner, kind, source, destination, category, at); err != nil {
						t.Fatal(err)
					}
				}
				f.input.ActualBalanceMinor = bound
				result, err := f.service.Reconcile(incomeContext(t), f.owner, "ft17c-range-0123456789", f.input)
				if horizon == "same-instant" {
					if err != nil || result.Snapshot().DifferenceMinor != direction*100 || reconcileBalance(t, f) != bound {
						t.Fatal("same-instant grouped effects incorrectly rejected", err)
					}
					assertTableCount(t, f.migrator, "transactions", 3)
				} else {
					var validation *application.ValidationError
					if !errors.As(err, &validation) || result.Snapshot().AccountID != "" {
						t.Fatal("all-instant breach accepted", err)
					}
					assertTableCount(t, f.migrator, "transactions", 2)
					assertTableCount(t, f.migrator, "idempotency_records", 0)
					if reconcileBalance(t, f) != opening {
						t.Fatal("range rollback changed current valid balance")
					}
				}
			})
		}
	}
}

type reconciliationClockUOW struct {
	base application.ReconciliationUnitOfWork
	now  time.Time
}
type reconciliationClockTx struct {
	application.ReconciliationTransaction
	now time.Time
}

func (c reconciliationClockUOW) WithinReconciliation(ctx context.Context, fn func(application.ReconciliationTransaction) (bool, error)) error {
	return c.base.WithinReconciliation(ctx, func(tx application.ReconciliationTransaction) (bool, error) {
		return fn(reconciliationClockTx{tx, c.now})
	})
}
func (c reconciliationClockTx) DatabaseNow(ctx context.Context) (time.Time, error) {
	if _, err := c.ReconciliationTransaction.DatabaseNow(ctx); err != nil {
		return time.Time{}, err
	}
	return c.now, nil
}

func TestReconciliationFullStackControlledClockBoundary(t *testing.T) {
	for _, offset := range []time.Duration{5 * time.Minute, 5*time.Minute + time.Microsecond} {
		t.Run(offset.String(), func(t *testing.T) {
			f := newReconciliationFixture(t)
			now := f.now.Add(123456 * time.Microsecond)
			f.input.OccurredAt = now.Add(offset).In(time.FixedZone("Bangkok", 7*3600))
			f.input.ActualBalanceMinor = -1000
			result, err := application.NewReconciliationService(reconciliationClockUOW{f.repo, now}).Reconcile(incomeContext(t), f.owner, "ft17c-clock-0123456789", f.input)
			if offset == 5*time.Minute {
				if err != nil || !result.Snapshot().OccurredAt.Equal(now.Add(offset)) {
					t.Fatal("exact controlled +5m rejected", err)
				}
			} else {
				var validation *application.ValidationError
				if !errors.As(err, &validation) || len(validation.FieldErrors["occurredAt"]) == 0 {
					t.Fatal("controlled +5m+1us accepted")
				}
				assertTableCount(t, f.migrator, "idempotency_records", 0)
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			t.Log("controlled database-clock value after actual SQL clock read; real PostgreSQL transaction and UTC microsecond boundary")
		})
	}
}

var _ application.IncomeUnitOfWork = (*heldReconciliationWriter)(nil)
var _ application.TransferUnitOfWork = (*heldReconciliationWriter)(nil)
var _ application.TransactionEditUnitOfWork = (*heldReconciliationWriter)(nil)
var _ application.TransactionLifecycleUnitOfWork = (*heldReconciliationWriter)(nil)
var _ application.ReconciliationUnitOfWork = (*heldReconciliationWriter)(nil)
