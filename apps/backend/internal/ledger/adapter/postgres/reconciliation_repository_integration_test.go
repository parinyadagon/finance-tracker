package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"math"
	"reflect"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

func TestReconciliationRepositoryConcurrentWriterMatrix(t *testing.T) {
	for _, kind := range []string{"income-create", "edit", "account-move", "transfer", "delete", "undo", "reconcile"} {
		t.Run(kind, func(t *testing.T) {
			f := newReconciliationFixture(t)
			ctx := incomeContext(t)
			edits := application.NewTransactionEditService(f.repo, f.repo, func() time.Time { return f.now })
			lifecycle := application.NewTransactionLifecycleService(f.repo, ledgertoken.UndoGenerator{})
			var id string
			var token string
			base, effect := int64(-1000), int64(100)
			if kind == "edit" || kind == "account-move" || kind == "delete" || kind == "undo" {
				created, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "writer-setup-0123456789", f.incomeFixture.input)
				if err != nil {
					t.Fatal(err)
				}
				id = created.ID
				base = -900
				if kind == "undo" {
					deleted, err := lifecycle.DeleteTransaction(ctx, f.owner, id, 1)
					if err != nil {
						t.Fatal(err)
					}
					token = deleted.UndoToken
					base = -1000
				}
			}
			var other string
			if kind == "account-move" || kind == "transfer" {
				a, err := application.NewAccountService(f.repo, f.repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Other", AccountType: "bank", TrackingStartDate: "2026-09-28"})
				if err != nil {
					t.Fatal(err)
				}
				other = a.ID
				effect = -100
			}
			if kind == "delete" {
				effect = -100
			}
			f.input.ActualBalanceMinor = -1100
			blocker, err := f.migrator.BeginTxx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE user_id=$1 ORDER BY id FOR UPDATE`, f.owner); err != nil {
				t.Fatal(err)
			}
			writer := make(chan error, 1)
			go func() {
				var err error
				switch kind {
				case "income-create":
					_, err = f.incomeFixture.service.CreateIncome(ctx, f.owner, "writer-create-0123456789", f.incomeFixture.input)
				case "edit", "account-move":
					dest := f.input.AccountID
					amount := int64(200)
					if kind == "account-move" {
						dest = other
						amount = 100
					}
					_, err = edits.UpdateTransaction(ctx, f.owner, id, application.UpdateTransactionInput{Type: "income", DestinationAccountID: dest, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: amount, OccurredAt: f.now, Version: 1})
				case "transfer":
					_, err = application.NewTransferService(f.repo, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "writer-transfer-0123456789", application.CreateTransferInput{SourceAccountID: f.input.AccountID, DestinationAccountID: other, AmountMinor: 100, OccurredAt: f.now})
				case "delete":
					_, err = lifecycle.DeleteTransaction(ctx, f.owner, id, 1)
				case "undo":
					_, err = lifecycle.UndoTransaction(ctx, f.owner, token)
				case "reconcile":
					otherInput := f.input
					otherInput.ActualBalanceMinor = -900
					_, err = f.service.Reconcile(ctx, f.owner, "writer-reconcile-0123456789", otherInput)
				}
				writer <- err
			}()
			result := startReconciliation(ctx, f.service, f.owner, "reconcile-0123456789", f.input)
			deadline := time.Now().Add(5 * time.Second)
			waiters := 0
			for time.Now().Before(deadline) {
				if err := f.migrator.Get(&waiters, `SELECT count(DISTINCT waiting.pid) FROM pg_locks waiting JOIN pg_locks target ON target.pid=waiting.pid WHERE NOT waiting.granted AND target.relation='accounts'::regclass`); err != nil {
					t.Fatal(err)
				}
				if waiters >= 2 {
					break
				}
				time.Sleep(10 * time.Millisecond)
			}
			if waiters < 2 {
				t.Fatal("both writers did not reach account lock barrier")
			}
			if err := blocker.Commit(); err != nil {
				t.Fatal(err)
			}
			out := receiveReconciliation(t, result)
			if out.err != nil {
				t.Fatal(out.err)
			}
			select {
			case err := <-writer:
				if err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal("writer deadlock")
			}
			calculated := out.result.Snapshot().CalculatedBalanceMinor
			final := reconcileBalance(t, f)
			if kind == "reconcile" {
				if !(calculated == -1000 && final == -900 || calculated == -900 && final == -1100) {
					t.Fatalf("not serial reconcile result calculated=%d final=%d", calculated, final)
				}
			} else if !((calculated == base && final == -1100+effect) || (calculated == base+effect && final == -1100)) {
				t.Fatalf("not serial %s base=%d effect=%d calculated=%d final=%d", kind, base, effect, calculated, final)
			}
			if other != "" {
				var balance int64
				if err := f.migrator.Get(&balance, `SELECT COALESCE(SUM(amount_minor),0)::bigint FROM transactions WHERE user_id=$1 AND destination_account_id=$2 AND deleted_at IS NULL`, f.owner, other); err != nil || balance != 100 {
					t.Fatalf("secondary account serial effect %d %v", balance, err)
				}
			}
			t.Logf("pg_locks confirmed two waiting account writers; serial outcome for %s", kind)
		})
	}
}

type reconciliationFixture struct {
	incomeFixture
	repo    *ledgerpostgres.Repository
	service *application.ReconciliationService
	input   application.ReconcileInput
}

func newReconciliationFixture(t *testing.T) reconciliationFixture {
	t.Helper()
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	return reconciliationFixture{incomeFixture: f, repo: repo, service: application.NewReconciliationService(repo), input: application.ReconcileInput{AccountID: f.input.DestinationAccountID, ActualBalanceMinor: -1200, OccurredAt: f.now, Reason: " cash count "}}
}

func (f reconciliationFixture) reconcile(t *testing.T, key string) application.ReconciliationResult {
	t.Helper()
	result, err := f.service.Reconcile(incomeContext(t), f.owner, key, f.input)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func reconcileBalance(t *testing.T, f reconciliationFixture) int64 {
	t.Helper()
	var value int64
	if err := f.migrator.Get(&value, `SELECT (a.opening_balance_minor::numeric+COALESCE(SUM(CASE WHEN t.destination_account_id=a.id THEN t.amount_minor::numeric ELSE -t.amount_minor::numeric END),0))::bigint FROM accounts a LEFT JOIN transactions t ON t.user_id=a.user_id AND (t.source_account_id=a.id OR t.destination_account_id=a.id) AND t.deleted_at IS NULL AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date>=a.tracking_start_date WHERE a.id=$1 GROUP BY a.id`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	return value
}

func TestReconciliationRepositoryCreatesBothSignsAndFinalizesNoOp(t *testing.T) {
	for _, actual := range []int64{-1200, -800, -1000, 0} {
		t.Run(fmt.Sprint(actual), func(t *testing.T) {
			f := newReconciliationFixture(t)
			f.input.ActualBalanceMinor = actual
			result := f.reconcile(t, "reconcile-0123456789")
			snapshot := result.Snapshot()
			ref, created := result.Adjustment()
			if snapshot.CalculatedBalanceMinor != -1000 || snapshot.ActualBalanceMinor != actual || snapshot.DifferenceMinor != actual+1000 || created != (actual != -1000) {
				t.Fatalf("wrong result %+v", snapshot)
			}
			var finalized, used bool
			if err := f.migrator.Get(&finalized, `SELECT response_metadata <> '{}'::jsonb AND (resource_id IS NOT NULL)=$2 FROM idempotency_records WHERE user_id=$1 AND operation='reconcile_account'`, f.owner, created); err != nil || !finalized {
				t.Fatalf("finalize %v %v", finalized, err)
			}
			if err := f.migrator.Get(&used, `SELECT first_used_at IS NOT NULL FROM accounts WHERE id=$1`, f.input.AccountID); err != nil || used != created {
				t.Fatalf("usage %v %v", used, err)
			}
			if created {
				var shape bool
				if err := f.migrator.Get(&shape, `SELECT type='adjustment' AND category_id IS NULL AND note='cash count' AND amount_minor=abs($2::bigint) AND (source_account_id IS NOT NULL)=($2::bigint<0) AND (destination_account_id IS NOT NULL)=($2::bigint>0) AND version=1 FROM transactions WHERE id=$1`, ref.ID, snapshot.DifferenceMinor); err != nil || !shape {
					t.Fatalf("shape %v %v", shape, err)
				}
			}
			if got := reconcileBalance(t, f); got != actual {
				t.Fatalf("balance %d", got)
			}
			assertTableCount(t, f.migrator, "transactions", map[bool]int{true: 1, false: 0}[created])
			if replay := f.reconcile(t, "reconcile-0123456789"); !reflect.DeepEqual(replay, result) {
				t.Fatal("replay changed")
			}
		})
	}
}

type observedReconciliationUOW struct {
	base       application.ReconciliationUnitOfWork
	stage      string
	afterClaim func(bool) error
}

func (o *observedReconciliationUOW) WithinReconciliation(ctx context.Context, fn func(application.ReconciliationTransaction) (bool, error)) error {
	return o.base.WithinReconciliation(ctx, func(tx application.ReconciliationTransaction) (bool, error) {
		return fn(&observedReconciliationTx{ReconciliationTransaction: tx, observer: o})
	})
}

type observedReconciliationTx struct {
	application.ReconciliationTransaction
	observer *observedReconciliationUOW
}

func (t *observedReconciliationTx) fail(stage string) error {
	if t.observer.stage == stage {
		return errors.New("injected reconciliation failure")
	}
	return nil
}
func (t *observedReconciliationTx) Claim(ctx context.Context, r idempotency.Request) (bool, error) {
	claimed, err := t.ReconciliationTransaction.Claim(ctx, r)
	if err == nil && t.observer.afterClaim != nil {
		err = t.observer.afterClaim(claimed)
	}
	return claimed, err
}
func (t *observedReconciliationTx) BalanceAt(ctx context.Context, owner domain.UserID, id domain.AccountID, at time.Time) (domain.BalanceMinor, error) {
	v, err := t.ReconciliationTransaction.BalanceAt(ctx, owner, id, at)
	if err != nil {
		return 0, err
	}
	return v, t.fail("query")
}
func (t *observedReconciliationTx) InsertAdjustment(ctx context.Context, row domain.Transaction) error {
	if err := t.ReconciliationTransaction.InsertAdjustment(ctx, row); err != nil {
		return err
	}
	return t.fail("insert")
}
func (t *observedReconciliationTx) AccountBalancesWithinRange(ctx context.Context, owner domain.UserID, id domain.AccountID) (bool, error) {
	v, err := t.ReconciliationTransaction.AccountBalancesWithinRange(ctx, owner, id)
	if err != nil {
		return false, err
	}
	return v, t.fail("range")
}
func (t *observedReconciliationTx) MarkAdjustmentReferencesUsed(ctx context.Context, row domain.Transaction) error {
	if err := t.ReconciliationTransaction.MarkAdjustmentReferencesUsed(ctx, row); err != nil {
		return err
	}
	return t.fail("marker")
}
func (t *observedReconciliationTx) Complete(ctx context.Context, r idempotency.Request, record idempotency.Record) error {
	if err := t.ReconciliationTransaction.Complete(ctx, r, record); err != nil {
		return err
	}
	return t.fail("finalize")
}

type reconciliationOutcome struct {
	result application.ReconciliationResult
	err    error
}

func startReconciliation(ctx context.Context, service *application.ReconciliationService, owner, key string, input application.ReconcileInput) <-chan reconciliationOutcome {
	ch := make(chan reconciliationOutcome, 1)
	go func() { r, err := service.Reconcile(ctx, owner, key, input); ch <- reconciliationOutcome{r, err} }()
	return ch
}
func receiveReconciliation(t *testing.T, ch <-chan reconciliationOutcome) reconciliationOutcome {
	t.Helper()
	select {
	case result := <-ch:
		return result
	case <-time.After(12 * time.Second):
		t.Fatal("reconciliation did not finish")
		return reconciliationOutcome{}
	}
}

func TestReconciliationRepositoryConcurrentKeysAndRollbackTakeover(t *testing.T) {
	for _, kind := range []string{"created", "no-op", "different", "rollback"} {
		t.Run(kind, func(t *testing.T) {
			f := newReconciliationFixture(t)
			if kind == "no-op" {
				f.input.ActualBalanceMinor = -1000
			}
			claimed, release := make(chan struct{}), make(chan struct{})
			released := false
			defer func() {
				if !released {
					close(release)
				}
			}()
			wrapped := &observedReconciliationUOW{base: f.repo, afterClaim: func(yes bool) error {
				if yes {
					close(claimed)
					<-release
				}
				if kind == "rollback" {
					return errors.New("rollback winner")
				}
				return nil
			}}
			first := startReconciliation(incomeContext(t), application.NewReconciliationService(wrapped), f.owner, "reconcile-0123456789", f.input)
			select {
			case <-claimed:
			case <-time.After(5 * time.Second):
				t.Fatal("claim barrier timeout")
			}
			input := f.input
			if kind == "different" {
				input.Reason = "another"
			}
			second := startReconciliation(incomeContext(t), f.service, f.owner, "reconcile-0123456789", input)
			waitForIncomeLock(t, f.migrator, "idempotency_records")
			close(release)
			released = true
			a, b := receiveReconciliation(t, first), receiveReconciliation(t, second)
			if kind == "rollback" {
				if a.err == nil || b.err != nil {
					t.Fatalf("takeover errors %v %v", a.err, b.err)
				}
			} else if kind == "different" {
				if a.err != nil || !errors.Is(b.err, application.ErrIdempotencyConflict) {
					t.Fatalf("conflict errors %v %v", a.err, b.err)
				}
			} else if a.err != nil || b.err != nil || !reflect.DeepEqual(a.result, b.result) {
				t.Fatalf("replay outcomes %v %v", a.err, b.err)
			}
			count := 1
			if kind == "no-op" {
				count = 0
			}
			assertTableCount(t, f.migrator, "transactions", count)
			assertTableCount(t, f.migrator, "idempotency_records", 1)
		})
	}
}

func TestReconciliationRepositoryFreshBalanceAfterAccountLock(t *testing.T) {
	f := newReconciliationFixture(t)
	ctx := incomeContext(t)
	blocker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	result := startReconciliation(ctx, f.service, f.owner, "reconcile-0123456789", f.input)
	waitForIncomeLock(t, f.migrator, "accounts")
	if _, err := blocker.ExecContext(ctx, `INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at) VALUES(gen_random_uuid(),$1,'income',100,$2,$3,$4)`, f.owner, f.input.AccountID, f.incomeFixture.input.CategoryID, f.now); err != nil {
		t.Fatal(err)
	}
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	out := receiveReconciliation(t, result)
	if out.err != nil {
		t.Fatal(out.err)
	}
	if snapshot := out.result.Snapshot(); snapshot.CalculatedBalanceMinor != -900 || snapshot.DifferenceMinor != -300 || reconcileBalance(t, f) != -1200 {
		t.Fatalf("stale snapshot %+v", snapshot)
	}
	t.Log("pg_locks observed reconciliation blocked on accounts before committed income; fresh SELECT included +100")
}

func TestReconciliationRepositoryLatestArchivedAndTrackingStateAfterWait(t *testing.T) {
	for _, state := range []string{"archived", "tracking"} {
		t.Run(state, func(t *testing.T) {
			f := newReconciliationFixture(t)
			ctx := incomeContext(t)
			blocker, err := f.migrator.BeginTxx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err := blocker.Exec(`SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.input.AccountID); err != nil {
				t.Fatal(err)
			}
			result := startReconciliation(ctx, f.service, f.owner, "reconcile-0123456789", f.input)
			waitForIncomeLock(t, f.migrator, "accounts")
			query := `UPDATE accounts SET archived_at=clock_timestamp() WHERE id=$1`
			field := "accountId"
			if state == "tracking" {
				query = `UPDATE accounts SET tracking_start_date='2026-09-29' WHERE id=$1`
				field = "occurredAt"
			}
			if _, err := blocker.Exec(query, f.input.AccountID); err != nil {
				t.Fatal(err)
			}
			if err := blocker.Commit(); err != nil {
				t.Fatal(err)
			}
			out := receiveReconciliation(t, result)
			var validation *application.ValidationError
			if !errors.As(out.err, &validation) || len(validation.FieldErrors[field]) == 0 {
				t.Fatalf("latest state ignored %v", out.err)
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 0)
		})
	}
}

func TestReconciliationRepositoryClockIsReadAfterWaitingForAccountLock(t *testing.T) {
	f := newReconciliationFixture(t)
	ctx := incomeContext(t)
	blocker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.Exec(`SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	if err := f.migrator.Get(&f.input.OccurredAt, `SELECT clock_timestamp()+interval '5 minutes 200 milliseconds'`); err != nil {
		t.Fatal(err)
	}
	f.input.ActualBalanceMinor = -1000
	result := startReconciliation(ctx, f.service, f.owner, "clock-wait-0123456789", f.input)
	waitForIncomeLock(t, f.migrator, "accounts")
	deadline := time.Now().Add(3 * time.Second)
	ready := false
	for time.Now().Before(deadline) {
		if err := f.migrator.Get(&ready, `SELECT clock_timestamp() >= $1::timestamptz-interval '5 minutes'`, f.input.OccurredAt); err != nil {
			t.Fatal(err)
		}
		if ready {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if !ready {
		t.Fatal("database clock did not reach occurrence boundary")
	}
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	out := receiveReconciliation(t, result)
	if out.err != nil {
		t.Fatal("stale server clock rejected after lock", out.err)
	}
	if _, created := out.result.Adjustment(); created {
		t.Fatal("clock no-op created transaction")
	}
	t.Log("pg_locks barrier and database-clock boundary proved latest clock is sampled after account wait")
}

func TestReconciliationRepositoryAllStagesRollback(t *testing.T) {
	for _, stage := range []string{"query", "insert", "range", "marker", "finalize", "deferred-commit"} {
		t.Run(stage, func(t *testing.T) {
			f := newReconciliationFixture(t)
			if stage == "deferred-commit" {
				_, err := f.migrator.Exec(`CREATE FUNCTION reject_reconciliation_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic deferred failure'; END $$; CREATE CONSTRAINT TRIGGER reject_reconciliation_commit AFTER INSERT ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_reconciliation_commit()`)
				if err != nil {
					t.Fatal(err)
				}
			}
			service := application.NewReconciliationService(&observedReconciliationUOW{base: f.repo, stage: stage})
			result, err := service.Reconcile(incomeContext(t), f.owner, "reconcile-0123456789", f.input)
			if err == nil || result.Snapshot().AccountID != "" {
				t.Fatal("failure returned success")
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 0)
			var used bool
			if err := f.migrator.Get(&used, `SELECT first_used_at IS NOT NULL FROM accounts WHERE id=$1`, f.input.AccountID); err != nil || used {
				t.Fatal("partial marker", err)
			}
		})
	}
}

func TestReconciliationRepositoryExplicitIsolationAndNoOpFinalizationGuard(t *testing.T) {
	f := newReconciliationFixture(t)
	f.runtime.SetMaxOpenConns(1)
	if _, err := f.runtime.Exec(`SET default_transaction_isolation='serializable'`); err != nil {
		t.Fatal(err)
	}
	err := f.repo.WithinReconciliation(incomeContext(t), func(tx application.ReconciliationTransaction) (bool, error) {
		request := idempotency.Request{UserID: f.owner, Operation: "reconcile_account", Key: "isolation-0123456789"}
		if claimed, err := tx.Claim(context.Background(), request); err != nil || !claimed {
			t.Fatalf("claim %v", err)
		}
		if err := tx.Complete(context.Background(), request, idempotency.Record{Metadata: []byte(`{"kind":"no-op"}`)}); err != nil {
			t.Fatal(err)
		}
		if err := tx.Complete(context.Background(), request, idempotency.Record{Metadata: []byte(`{"kind":"second"}`)}); err == nil {
			t.Fatal("no-op finalized twice")
		}
		return true, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	// A SERIALIZABLE transaction would reject this read after the concurrent update.
	f.input.ActualBalanceMinor = -1000
	wrapped := &observedReconciliationUOW{base: f.repo, afterClaim: func(bool) error {
		_, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=-900 WHERE id=$1`, f.input.AccountID)
		return err
	}}
	result, err := application.NewReconciliationService(wrapped).Reconcile(incomeContext(t), f.owner, "reconcile-0123456789", f.input)
	if err != nil || result.Snapshot().CalculatedBalanceMinor != -900 {
		t.Fatalf("isolation not READ COMMITTED %v", err)
	}
}

func TestReconciliationRepositoryTimestampPrecisionAndHistoryFormula(t *testing.T) {
	f := newReconciliationFixture(t)
	accountService := application.NewAccountService(f.repo, f.repo)
	other, err := accountService.CreateAccount(context.Background(), f.owner, application.CreateAccountInput{Name: "Other", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var expenseCategory string
	if err := f.migrator.Get(&expenseCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	at := f.now.Add(123456 * time.Microsecond)
	f.input.OccurredAt = at.Add(999 * time.Nanosecond)
	rows := []struct {
		kind                   string
		amount                 int64
		source, dest, category any
		when                   time.Time
		deleted                bool
	}{
		{"income", 100, nil, f.input.AccountID, f.incomeFixture.input.CategoryID, at, false},
		{"expense", 20, f.input.AccountID, nil, expenseCategory, at.Add(-time.Second), false},
		{"transfer", 30, f.input.AccountID, other.ID, nil, at, false},
		{"transfer", 40, other.ID, f.input.AccountID, nil, at, false},
		{"adjustment", 5, nil, f.input.AccountID, nil, at, false},
		{"adjustment", 6, f.input.AccountID, nil, nil, at, false},
		{"income", 700, nil, f.input.AccountID, f.incomeFixture.input.CategoryID, at.Add(time.Microsecond), false},
		{"income", 800, nil, f.input.AccountID, f.incomeFixture.input.CategoryID, at, true},
		{"income", 900, nil, f.input.AccountID, f.incomeFixture.input.CategoryID, time.Date(2026, 9, 27, 16, 59, 59, 0, time.UTC), false},
	}
	for _, row := range rows {
		var deleted any
		if row.deleted {
			deleted = at
		}
		if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,note,occurred_at,deleted_at,undo_expires_at,undo_token_hash) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,'history',$7,$8,CASE WHEN $8::timestamptz IS NULL THEN NULL ELSE $8::timestamptz+interval '10 seconds' END,CASE WHEN $8::timestamptz IS NULL THEN NULL ELSE decode(repeat('01',32),'hex') END)`, f.owner, row.kind, row.amount, row.source, row.dest, row.category, row.when, deleted); err != nil {
			t.Fatal(err)
		}
	}
	result := f.reconcile(t, "reconcile-0123456789")
	if snapshot := result.Snapshot(); snapshot.CalculatedBalanceMinor != -911 || snapshot.DifferenceMinor != -289 || !snapshot.OccurredAt.Equal(at) {
		t.Fatalf("formula/precision %+v", snapshot)
	}
	ref, _ := result.Adjustment()
	var stored time.Time
	if err := f.migrator.Get(&stored, `SELECT occurred_at FROM transactions WHERE id=$1`, ref.ID); err != nil || !stored.Equal(at) {
		t.Fatal("persisted precision mismatch", err)
	}
	f.input.OccurredAt = at.In(time.FixedZone("Bangkok", 7*3600))
	if replay := f.reconcile(t, "reconcile-0123456789"); !reflect.DeepEqual(replay, result) {
		t.Fatal("canonical replay mismatch")
	}
	if current := reconcileBalance(t, f); current != -1200+700 {
		t.Fatalf("current balance test fixture formula %d", current)
	}
}

func TestReconciliationRepositorySignedBoundsAndFutureOverflow(t *testing.T) {
	for _, opening := range []int64{math.MinInt64, math.MaxInt64} {
		t.Run(fmt.Sprint(opening), func(t *testing.T) {
			f := newReconciliationFixture(t)
			if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.AccountID, opening); err != nil {
				t.Fatal(err)
			}
			f.input.ActualBalanceMinor = opening
			f.reconcile(t, "reconcile-0123456789")
			f.input.ActualBalanceMinor = -opening - 1
			if _, err := f.service.Reconcile(incomeContext(t), f.owner, "reconcile-9876543210", f.input); err == nil {
				t.Fatal("overflow subtraction accepted")
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 1)
		})
	}
	for _, future := range []bool{false, true} {
		t.Run(fmt.Sprint("future=", future), func(t *testing.T) {
			f := newReconciliationFixture(t)
			if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.AccountID, int64(math.MaxInt64)-100); err != nil {
				t.Fatal(err)
			}
			at := f.now.Add(time.Second)
			if future {
				at = time.Now().UTC().Add(4 * time.Minute)
			}
			if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at)VALUES(gen_random_uuid(),$1,'income',100,$2,$3,$4)`, f.owner, f.input.AccountID, f.incomeFixture.input.CategoryID, at); err != nil {
				t.Fatal(err)
			}
			f.input.ActualBalanceMinor = math.MaxInt64
			if _, err := f.service.Reconcile(incomeContext(t), f.owner, "reconcile-0123456789", f.input); err == nil {
				t.Fatal("later overflow accepted")
			}
			assertTableCount(t, f.migrator, "transactions", 1)
			assertTableCount(t, f.migrator, "idempotency_records", 0)
		})
	}
}

func TestReconciliationRepositoryUserOperationScopesAndNoOpRollback(t *testing.T) {
	f := newReconciliationFixture(t)
	key := "reconcile-0123456789"
	if _, err := f.incomeFixture.service.CreateIncome(incomeContext(t), f.owner, key, f.incomeFixture.input); err != nil {
		t.Fatal(err)
	}
	f.reconcile(t, key)
	other := insertLedgerUser(t, f.migrator, "reconcile_scope_other")
	account, err := application.NewOnboardingService(f.repo).CreateFirstAccount(incomeContext(t), other, application.CreateFirstAccountInput{Name: "Other cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	input := f.input
	input.AccountID = account.ID
	input.ActualBalanceMinor = 0
	if _, err := f.service.Reconcile(incomeContext(t), other, key, input); err != nil {
		t.Fatal("user scope collided", err)
	}
	assertTableCount(t, f.migrator, "idempotency_records", 3)
	for _, stage := range []string{"finalize", "commit"} {
		t.Run(stage, func(t *testing.T) {
			f := newReconciliationFixture(t)
			f.input.ActualBalanceMinor = -1000
			if stage == "commit" {
				if _, err := f.migrator.Exec(`CREATE FUNCTION reject_noop_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic no-op deferred failure'; END $$; CREATE CONSTRAINT TRIGGER reject_noop_commit AFTER UPDATE ON idempotency_records DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_noop_commit()`); err != nil {
					t.Fatal(err)
				}
			}
			_, err := application.NewReconciliationService(&observedReconciliationUOW{base: f.repo, stage: stage}).Reconcile(incomeContext(t), f.owner, key, f.input)
			if err == nil {
				t.Fatal("no-op failure committed")
			}
			assertTableCount(t, f.migrator, "idempotency_records", 0)
			assertTableCount(t, f.migrator, "transactions", 0)
		})
	}
}

func TestReconciliationRepositoryPendingMetadataGuardAndEmptyMetadata(t *testing.T) {
	f := newReconciliationFixture(t)
	err := f.repo.WithinReconciliation(incomeContext(t), func(tx application.ReconciliationTransaction) (bool, error) {
		request := idempotency.Request{UserID: f.owner, Operation: "guard_test", Key: "guard-test-0123456789"}
		if _, err := tx.Claim(context.Background(), request); err != nil {
			return false, err
		}
		for _, raw := range []string{`{}`, `null`, `[]`, `42`, `"text"`} {
			if err := tx.Complete(context.Background(), request, idempotency.Record{Metadata: []byte(raw)}); err == nil {
				t.Fatal("empty/nonobject metadata finalized")
			}
		}
		if err := tx.Complete(context.Background(), request, idempotency.Record{Metadata: []byte(`{"finalized":true}`)}); err != nil {
			return false, err
		}
		record, err := tx.Read(context.Background(), request)
		if err != nil {
			return false, err
		}
		if record.ResourceID != nil {
			t.Fatal("SQL NULL did not remain nullable")
		}
		if err := tx.Complete(context.Background(), request, idempotency.Record{Metadata: []byte(`{"finalized":"again"}`)}); err == nil {
			t.Fatal("NULL resource allowed second completion")
		}
		return true, nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
