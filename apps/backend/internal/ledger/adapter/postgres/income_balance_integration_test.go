package postgres_test

import (
	"context"
	"errors"
	"math"
	"os"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"github.com/jackc/pgx/v5"
)

func TestIncomeBalanceOverflowRollsBackAndLeavesAccountReadable(t *testing.T) {
	f := newIncomeFixture(t)
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.DestinationAccountID, int64(math.MaxInt64)); err != nil {
		t.Fatal(err)
	}
	f.input.AmountMinor = 1
	result, err := f.service.CreateIncome(context.Background(), f.owner, "overflow-intent-012345", f.input)
	var validation *application.ValidationError
	if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) != 1 || validation.FieldErrors["amountMinor"][0] != "invalid" || result != (application.IncomeResult{}) {
		t.Fatalf("result=%#v error=%v; want amount validation and no success", result, err)
	}
	assertNoIncomeWrites(t, f)
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts, err := application.NewAccountService(repo, repo).ListActiveAccounts(context.Background(), f.owner)
	if err != nil || len(accounts) != 1 || accounts[0].BalanceMinor != math.MaxInt64 {
		t.Fatalf("accounts=%#v error=%v", accounts, err)
	}
	// Rejected claims must be reusable after correcting the untouched account.
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.DestinationAccountID, int64(math.MaxInt64-1)); err != nil {
		t.Fatal(err)
	}
	result, err = f.service.CreateIncome(context.Background(), f.owner, "overflow-intent-012345", f.input)
	if err != nil || result.ID == "" {
		t.Fatalf("retry=%#v error=%v", result, err)
	}
	accounts, err = application.NewAccountService(repo, repo).ListActiveAccounts(context.Background(), f.owner)
	if err != nil || len(accounts) != 1 || accounts[0].BalanceMinor != math.MaxInt64 {
		t.Fatalf("maximum balance accounts=%#v error=%v", accounts, err)
	}
}

func TestIncomeBalanceRangeQueryFailureRollsBack(t *testing.T) {
	f := newIncomeFixture(t)
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := f.migrator.Exec(`REVOKE SELECT ON transactions FROM ` + role); err != nil {
		t.Fatal(err)
	}
	result, err := f.service.CreateIncome(context.Background(), f.owner, "query-failure-012345", f.input)
	var validation *application.ValidationError
	if err == nil || errors.As(err, &validation) || result != (application.IncomeResult{}) || err.Error() != "transaction balance range query failed" {
		t.Fatalf("result=%#v error=%v; want safe query failure", result, err)
	}
	assertNoIncomeWrites(t, f)
}

func TestIncomeBalanceRangeChecksEveryInstant(t *testing.T) {
	for _, tc := range []struct {
		name            string
		opening, amount int64
		offset          time.Duration
		seed            func(*testing.T, incomeFixture)
		valid           bool
		balance         int64
	}{
		{
			name: "backdated overflow before a later expense", opening: math.MaxInt64 - 10, amount: 11, offset: -3 * time.Minute,
			seed: func(t *testing.T, f incomeFixture) {
				seedBalanceEntry(t, f, "expense", 20, f.now.Add(-2*time.Minute), false)
			},
		},
		{
			name: "later accepted income would overflow", opening: math.MaxInt64 - 25, amount: 10,
			seed: func(t *testing.T, f incomeFixture) {
				seedBalanceEntry(t, f, "income", 20, f.now.Add(4*time.Minute), false)
			},
		},
		{name: "candidate within future allowance", opening: math.MaxInt64, amount: 1, offset: 4 * time.Minute},
		{
			name: "same instant effects are combined", opening: math.MaxInt64 - 1, amount: 1, valid: true, balance: math.MaxInt64,
			seed: func(t *testing.T, f incomeFixture) {
				seedBalanceEntry(t, f, "income", 30, f.now, false)
				seedBalanceEntry(t, f, "expense", 30, f.now, false)
			},
		},
		{
			name: "tracking and soft deletion filters", opening: math.MaxInt64 - 1, amount: 1, valid: true, balance: math.MaxInt64,
			seed: func(t *testing.T, f incomeFixture) {
				seedBalanceEntry(t, f, "income", 100, time.Date(2026, 9, 27, 16, 59, 59, 0, time.UTC), false)
				seedBalanceEntry(t, f, "income", 100, f.now, true)
			},
		},
		{
			name: "Bangkok tracking midnight is included", opening: math.MaxInt64 - 1, amount: 1,
			seed: func(t *testing.T, f incomeFixture) {
				seedBalanceEntry(t, f, "income", 1, time.Date(2026, 9, 27, 17, 0, 0, 0, time.UTC), false)
			},
		},
		{name: "negative balance remains valid", opening: math.MinInt64, amount: 1, valid: true, balance: math.MinInt64 + 1},
		{
			name: "lower bound at a shared instant is valid", opening: math.MinInt64, amount: 1, valid: true, balance: math.MinInt64,
			seed: func(t *testing.T, f incomeFixture) { seedBalanceEntry(t, f, "expense", 1, f.now, false) },
		},
		{
			name: "lower bound violation is rejected", opening: math.MinInt64, amount: 1,
			seed: func(t *testing.T, f incomeFixture) { seedBalanceEntry(t, f, "expense", 2, f.now, false) },
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newIncomeFixture(t)
			if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.DestinationAccountID, tc.opening); err != nil {
				t.Fatal(err)
			}
			if tc.seed != nil {
				tc.seed(t, f)
			}
			var before int
			if err := f.migrator.Get(&before, `SELECT COUNT(*) FROM transactions`); err != nil {
				t.Fatal(err)
			}
			f.input.AmountMinor, f.input.OccurredAt = tc.amount, f.now.Add(tc.offset)
			result, err := f.service.CreateIncome(context.Background(), f.owner, "range-instant-012345", f.input)
			if tc.valid {
				if err != nil || result.ID == "" {
					t.Fatalf("result=%#v error=%v", result, err)
				}
				repo := ledgerpostgres.NewRepository(f.runtime)
				accounts, err := application.NewAccountService(repo, repo).ListActiveAccounts(context.Background(), f.owner)
				if err != nil || len(accounts) != 1 || accounts[0].BalanceMinor != tc.balance {
					t.Fatalf("accounts=%#v error=%v", accounts, err)
				}
			} else {
				var validation *application.ValidationError
				if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 || result.ID != "" {
					t.Fatalf("result=%#v error=%v", result, err)
				}
				assertTableCount(t, f.migrator, "transactions", before)
				assertTableCount(t, f.migrator, "idempotency_records", 0)
				var unchanged bool
				if err := f.migrator.Get(&unchanged, `SELECT a.first_used_at IS NULL AND c.first_used_at IS NULL FROM accounts a,categories c WHERE a.id=$1 AND c.id=$2`, f.input.DestinationAccountID, f.input.CategoryID); err != nil || !unchanged {
					t.Fatalf("markers unchanged=%v error=%v", unchanged, err)
				}
			}
		})
	}
}

func seedBalanceEntry(t *testing.T, f incomeFixture, kind string, amount int64, occurred time.Time, deleted bool) {
	t.Helper()
	var source, destination any
	category := f.input.CategoryID
	if kind == "expense" {
		source = f.input.DestinationAccountID
		if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner); err != nil {
			t.Fatal(err)
		}
	} else {
		destination = f.input.DestinationAccountID
	}
	var id string
	if err := f.migrator.Get(&id, `INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,occurred_at)
  VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7) RETURNING id::text`, f.owner, kind, amount, source, destination, category, occurred); err != nil {
		t.Fatal(err)
	}
	if deleted {
		if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('03',32),'hex') WHERE id=$1`, id); err != nil {
			t.Fatal(err)
		}
	}
}

func TestIncomeBalanceConcurrentDifferentKeysCannotOverflow(t *testing.T) {
	f := newIncomeFixture(t)
	ctx := incomeContext(t)
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, f.input.DestinationAccountID, int64(math.MaxInt64-1)); err != nil {
		t.Fatal(err)
	}
	f.input.AmountMinor = 1
	inserted, release := make(chan struct{}), make(chan struct{})
	released := false
	t.Cleanup(func() {
		if !released {
			close(release)
		}
	})
	leader := application.NewIncomeService(&observedIncomeUOW{base: ledgerpostgres.NewRepository(f.runtime), afterInsert: func() error {
		close(inserted)
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}}, func() time.Time { return f.now })
	first := startIncome(ctx, leader, f.owner, "boundary-leader-012345", f.input)
	select {
	case <-inserted:
	case <-ctx.Done():
		t.Fatal("first income never inserted")
	}
	second := startIncome(ctx, f.service, f.owner, "boundary-follower-012345", f.input)
	waitForIncomeLock(t, f.migrator, "accounts")
	close(release)
	released = true
	a, b := receiveIncome(t, first), receiveIncome(t, second)
	var validation *application.ValidationError
	if a.err != nil || a.result.ID == "" || !errors.As(b.err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 || b.result.ID != "" {
		t.Fatalf("first=%#v second=%#v", a, b)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts, err := application.NewAccountService(repo, repo).ListActiveAccounts(ctx, f.owner)
	if err != nil || len(accounts) != 1 || accounts[0].BalanceMinor != math.MaxInt64 {
		t.Fatalf("accounts=%#v error=%v", accounts, err)
	}
}
