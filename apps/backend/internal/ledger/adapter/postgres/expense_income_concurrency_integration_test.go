package postgres_test

import (
	"context"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestIncomeAndExpenseShareAccountLockWithIndependentKeyScopes(t *testing.T) {
	f := newExpenseFixture(t)
	ctx := expenseContext(t)
	inserted, release := make(chan struct{}), make(chan struct{})
	released := false
	t.Cleanup(func() {
		if !released {
			close(release)
		}
	})
	leader := application.NewExpenseService(&observedExpenseUOW{base: ledgerpostgres.NewRepository(f.runtime), afterInsert: func() error {
		close(inserted)
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}}, func() time.Time { return f.now })
	const key = "shared-operation-012345"
	expense := startExpense(ctx, leader, f.owner, key, f.input)
	select {
	case <-inserted:
	case <-ctx.Done():
		t.Fatal("expense never inserted")
	}
	var category string
	if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	incomeService := application.NewIncomeService(ledgerpostgres.NewRepository(f.runtime), func() time.Time { return f.now })
	incomeInput := application.CreateIncomeInput{DestinationAccountID: f.input.SourceAccountID, CategoryID: category, AmountMinor: 250, OccurredAt: f.now}
	income := startIncome(ctx, incomeService, f.owner, key, incomeInput)
	waitForExpenseLock(t, f.migrator, "accounts")
	close(release)
	released = true
	a, b := receiveExpense(t, expense), receiveIncome(t, income)
	if a.err != nil || b.err != nil || a.result.ID == "" || b.result.ID == "" || a.result.ID == b.result.ID {
		t.Fatalf("expense=%#v income=%#v", a, b)
	}
	assertTableCount(t, f.migrator, "transactions", 2)
	assertTableCount(t, f.migrator, "idempotency_records", 2)
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts, err := application.NewAccountService(repo, repo).ListActiveAccounts(context.Background(), f.owner)
	if err != nil || len(accounts) != 1 || accounts[0].BalanceMinor != -850 {
		t.Fatalf("accounts=%#v error=%v", accounts, err)
	}
	if replay, err := f.service.CreateExpense(ctx, f.owner, key, f.input); err != nil || replay != a.result {
		t.Fatalf("expense replay=%#v error=%v", replay, err)
	}
	if replay, err := incomeService.CreateIncome(ctx, f.owner, key, incomeInput); err != nil || replay != b.result {
		t.Fatalf("income replay=%#v error=%v", replay, err)
	}
}
