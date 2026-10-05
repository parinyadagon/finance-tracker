package postgres_test

import (
	"context"
	"errors"
	"math"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
)

type editFixture struct {
	incomeFixture
	edits *application.TransactionEditService
	id    string
	input application.UpdateTransactionInput
}

func TestTransactionEditRepositoryChecksArchivedAccountBalanceRange(t *testing.T) {
	f := newEditFixture(t)
	// The existing income is valid, but flipping it to an expense would underflow
	// an archived account. Archived balances must be checked just like active ones.
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2,archived_at=now() WHERE id=$1`, f.incomeFixture.input.DestinationAccountID, int64(math.MinInt64+100)); err != nil {
		t.Fatal(err)
	}
	f.input.SourceAccountID = f.incomeFixture.input.DestinationAccountID
	_, err := f.edits.UpdateTransaction(context.Background(), f.owner, f.id, f.input)
	var validation *application.ValidationError
	if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 {
		t.Fatalf("underflow=%v", err)
	}
	read, err := f.edits.ReadTransaction(context.Background(), f.owner, f.id)
	if err != nil || read.Version != 1 || read.Type != "income" {
		t.Fatalf("read=%#v err=%v", read, err)
	}
}

func newEditFixture(t *testing.T) editFixture {
	t.Helper()
	f := newIncomeFixture(t)
	created, err := f.service.CreateIncome(context.Background(), f.owner, "edit-original-0123456789", f.input)
	if err != nil {
		t.Fatal(err)
	}
	repo := ledgerpostgres.NewRepository(f.runtime)
	a, err := application.NewService(repo, repo).CreateAccount(context.Background(), f.owner, application.CreateAccountInput{Name: "Second", AccountType: "bank", OpeningBalanceMinor: 1000, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	return editFixture{incomeFixture: f, edits: application.NewTransactionEditService(repo, repo, func() time.Time { return f.now }), id: created.ID, input: application.UpdateTransactionInput{Type: "expense", SourceAccountID: a.ID, CategoryID: category, AmountMinor: 150, Note: " แก้ไข ", OccurredAt: f.now, Version: 1}}
}
func TestTransactionEditRepositoryMovesEffectAndReturnsCommittedDetail(t *testing.T) {
	f := newEditFixture(t)
	ctx := context.Background()
	result, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, f.input)
	if err != nil {
		t.Fatal(err)
	}
	if result.ID != f.id || result.Version != 2 || result.Type != "expense" || result.SourceAccountID == nil || *result.SourceAccountID != f.input.SourceAccountID || result.DestinationAccountID != nil || result.Note == nil || *result.Note != "แก้ไข" {
		t.Fatalf("result=%#v", result)
	}
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range accounts {
		want := int64(-1000)
		if a.ID == f.input.SourceAccountID {
			want = 850
		}
		if a.BalanceMinor != want || !a.HasBeenUsed {
			t.Fatalf("account=%#v want=%d", a, want)
		}
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
	read, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
	if err != nil || read.Version != 2 || read.SourceAccountArchived || read.CategoryArchived {
		t.Fatalf("read=%#v err=%v", read, err)
	}
}
