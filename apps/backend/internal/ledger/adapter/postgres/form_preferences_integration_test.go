package postgres_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestFormPreferencesUseFullCommittedHistoryAndLatestCreatedAccount(t *testing.T) {
	f := newExpenseFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts := application.NewService(repo, repo)
	other, err := accounts.CreateAccount(context.Background(), f.owner, application.CreateAccountInput{Name: "Wallet", AccountType: "e_wallet", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var categories []string
	if err := f.migrator.Select(&categories, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY name_normalized,id LIMIT 2`, f.owner); err != nil {
		t.Fatal(err)
	}
	// Frequent category is deliberately outside the recent 20-row window.
	for i := range 25 {
		if _, err := f.migrator.Exec(`INSERT INTO transactions (id,user_id,type,amount_minor,source_account_id,category_id,occurred_at,created_at) VALUES ($1,$2,'expense',100,$3,$4,$5,$5)`, fmt.Sprintf("00000000-0000-4000-8000-%012d", i+1), f.owner, f.input.SourceAccountID, categories[1], f.now.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	for i := range 20 {
		if _, err := f.migrator.Exec(`INSERT INTO transactions (id,user_id,type,amount_minor,source_account_id,category_id,occurred_at,created_at) VALUES ($1,$2,'expense',100,$3,$4,$5,$6)`, fmt.Sprintf("00000000-0000-4000-8000-%012d", i+100), f.owner, other.ID, categories[0], f.now.Add(time.Hour), f.now.Add(time.Duration(i+100)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	// A new backdated entry still defines the last account used by the form.
	if _, err := f.migrator.Exec(`INSERT INTO transactions (id,user_id,type,amount_minor,source_account_id,category_id,occurred_at,created_at) VALUES ('00000000-0000-4000-8000-000000000999',$1,'expense',100,$2,$3,$4,$5)`, f.owner, f.input.SourceAccountID, categories[1], f.now, f.now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	result, err := application.NewFormPreferencesService(repo).ReadFormPreferences(context.Background(), f.owner, "expense")
	if err != nil || result.LastAccountID == nil || *result.LastAccountID != f.input.SourceAccountID || len(result.CategoryIDs) < 2 || result.CategoryIDs[0] != categories[1] {
		t.Fatalf("result=%#v err=%v", result, err)
	}
}
