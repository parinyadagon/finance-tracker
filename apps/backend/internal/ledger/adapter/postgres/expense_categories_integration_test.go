package postgres_test

import (
	"context"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestExpenseCategoriesExcludeIncomeArchivedAndOtherOwners(t *testing.T) {
	f := newExpenseFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	other := insertLedgerUser(t, f.migrator, "expense_categories_other")
	if _, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), other, application.CreateFirstAccountInput{Name: "Other", AccountType: "cash", TrackingStartDate: "2026-09-28"}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, f.input.CategoryID); err != nil {
		t.Fatal(err)
	}
	views := application.NewReadService(repo)
	got, err := views.ListActiveExpenseCategories(context.Background(), f.owner)
	if err != nil || len(got) == 0 {
		t.Fatalf("categories=%#v err=%v", got, err)
	}
	var expected int
	if err := f.migrator.Get(&expected, `SELECT count(*) FROM categories WHERE user_id=$1 AND type='expense' AND archived_at IS NULL`, f.owner); err != nil {
		t.Fatal(err)
	}
	if len(got) != expected {
		t.Fatalf("count=%d want=%d", len(got), expected)
	}
	for _, category := range got {
		var valid bool
		if err := f.migrator.Get(&valid, `SELECT user_id=$2 AND type='expense' AND archived_at IS NULL AND name=$3 AND color=$4 AND icon=$5 AND version=$6 FROM categories WHERE id=$1`, category.ID, f.owner, category.Name, category.Color, category.Icon, category.Version); err != nil || !valid {
			t.Fatalf("category=%#v valid=%v err=%v", category, valid, err)
		}
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE user_id=$1 AND type='expense'`, f.owner); err != nil {
		t.Fatal(err)
	}
	got, err = views.ListActiveExpenseCategories(context.Background(), f.owner)
	if err != nil || len(got) != 0 {
		t.Fatalf("empty=%#v err=%v", got, err)
	}
}
