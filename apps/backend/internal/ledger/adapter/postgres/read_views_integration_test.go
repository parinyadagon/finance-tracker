package postgres_test

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"

	"github.com/jackc/pgx/v5"
)

func TestAccountReadViewsDeriveIncomeBalanceAndUsage(t *testing.T) {
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts := application.NewAccountService(repo, repo)
	ctx := context.Background()
	// Opening Balance 1,000 baht + Income 500 baht.
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=100000 WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	f.input.AmountMinor = 50000
	first, err := f.service.CreateIncome(ctx, f.owner, "read-view-01234567", f.input)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := f.service.CreateIncome(ctx, f.owner, "read-view-01234567", f.input)
	if err != nil || first != replay {
		t.Fatalf("replay=%#v err=%v", replay, err)
	}
	list, err := accounts.ListActiveAccounts(ctx, f.owner)
	if err != nil || len(list) != 1 || list[0].BalanceMinor != 150000 || !list[0].HasBeenUsed {
		t.Fatalf("list=%#v err=%v", list, err)
	}
	input := application.UpdateAccountInput{CreateAccountInput: application.CreateAccountInput{Name: "Savings", AccountType: "bank", OpeningBalanceMinor: 100000, TrackingStartDate: "2026-09-28"}, Version: 1}
	updated, err := accounts.UpdateAccount(ctx, f.owner, f.input.DestinationAccountID, input)
	if err != nil || updated.BalanceMinor != 150000 || !updated.HasBeenUsed || updated.Version != 2 {
		t.Fatalf("updated=%#v err=%v", updated, err)
	}
	_, err = accounts.UpdateAccount(ctx, f.owner, f.input.DestinationAccountID, input)
	var conflict *application.AccountConflictError
	if !errors.As(err, &conflict) || conflict.Current.BalanceMinor != 150000 || !conflict.Current.HasBeenUsed {
		t.Fatalf("conflict=%#v err=%v", conflict, err)
	}
	input.Version = 2
	input.OpeningBalanceMinor++
	_, err = accounts.UpdateAccount(ctx, f.owner, f.input.DestinationAccountID, input)
	var validation *application.ValidationError
	if !errors.As(err, &validation) || len(validation.FieldErrors["openingBalanceMinor"]) == 0 {
		t.Fatalf("guard=%v", err)
	}
	if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('01',32),'hex') WHERE id=$1`, first.ID); err != nil {
		t.Fatal(err)
	}
	list, err = accounts.ListActiveAccounts(ctx, f.owner)
	if err != nil || list[0].BalanceMinor != 100000 || !list[0].HasBeenUsed {
		t.Fatalf("deleted list=%#v err=%v", list, err)
	}
}

func TestAccountBalancesUseAllLedgerSignsAndBangkokTrackingBoundary(t *testing.T) {
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	service := application.NewAccountService(repo, repo)
	ctx := context.Background()
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=100000 WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	other, err := service.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Wallet", AccountType: "e_wallet", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var expenseCategory string
	if err := f.migrator.Get(&expenseCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	for _, tx := range []struct {
		kind                          string
		amount                        int64
		source, destination, category any
		occurred                      time.Time
	}{
		{"income", 50000, nil, f.input.DestinationAccountID, f.input.CategoryID, f.now},
		{"expense", 20000, f.input.DestinationAccountID, nil, expenseCategory, f.now},
		{"transfer", 10000, f.input.DestinationAccountID, other.ID, nil, f.now},
		{"adjustment", 3000, nil, f.input.DestinationAccountID, nil, f.now},
		{"adjustment", 1000, f.input.DestinationAccountID, nil, nil, f.now},
		// Bangkok midnight is 17:00 UTC on the previous day.
		{"income", 7, nil, f.input.DestinationAccountID, f.input.CategoryID, time.Date(2026, 9, 27, 17, 0, 0, 0, time.UTC)},
		{"income", 80000, nil, f.input.DestinationAccountID, f.input.CategoryID, time.Date(2026, 9, 27, 16, 59, 59, 0, time.UTC)},
		{"income", 90000, nil, f.input.DestinationAccountID, f.input.CategoryID, time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC)},
	} {
		if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,note,occurred_at)
 VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,'fixture',$7)`, f.owner, tx.kind, tx.amount, tx.source, tx.destination, tx.category, tx.occurred); err != nil {
			t.Fatal(err)
		}
	}
	accounts, err := service.ListActiveAccounts(ctx, f.owner)
	if err != nil || len(accounts) != 2 {
		t.Fatalf("accounts=%#v err=%v", accounts, err)
	}
	for _, account := range accounts {
		want := int64(122007)
		if account.ID == other.ID {
			want = 10000
		}
		if account.BalanceMinor != want {
			t.Fatalf("balance=%#v want=%d", account, want)
		}
	}
}

func TestAccountSnapshotFailureRollsBackEdit(t *testing.T) {
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := f.migrator.Exec(`REVOKE SELECT ON transactions FROM ` + role); err != nil {
		t.Fatal(err)
	}
	result, err := application.NewAccountService(repo, repo).UpdateAccount(context.Background(), f.owner, f.input.DestinationAccountID, application.UpdateAccountInput{CreateAccountInput: application.CreateAccountInput{Name: "Should rollback", AccountType: "cash", OpeningBalanceMinor: -1000, TrackingStartDate: "2026-09-28"}, Version: 1})
	if err == nil || result.ID != "" {
		t.Fatalf("result=%#v err=%v", result, err)
	}
	var unchanged bool
	if err := f.migrator.Get(&unchanged, `SELECT name='Cash' AND version=1 FROM accounts WHERE id=$1`, f.input.DestinationAccountID); err != nil || !unchanged {
		t.Fatalf("unchanged=%v err=%v", unchanged, err)
	}
}

func TestTransactionReadViewsFilterOwnersArchivesDeletesAndOrder(t *testing.T) {
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	reader := application.NewReadService(repo)
	ctx := context.Background()
	categories, err := reader.ListActiveIncomeCategories(ctx, f.owner)
	if err != nil || len(categories) == 0 {
		t.Fatalf("categories=%#v err=%v", categories, err)
	}
	for _, category := range categories {
		if category.ID == "" || category.Name == "" || category.Color == "" || category.Icon == "" || category.Version != 1 {
			t.Fatalf("category=%#v", category)
		}
	}
	var otherCategory string
	if err := f.migrator.Get(&otherCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' AND id<>$2 LIMIT 1`, f.owner, f.input.CategoryID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, otherCategory); err != nil {
		t.Fatal(err)
	}
	filtered, err := reader.ListActiveIncomeCategories(ctx, f.owner)
	if err != nil || len(filtered) != len(categories)-1 {
		t.Fatalf("filtered=%#v err=%v", filtered, err)
	}
	var ids []string
	for i := 0; i < 22; i++ {
		input := f.input
		input.Note = ""
		input.OccurredAt = f.now.Add(-time.Duration(i) * time.Second)
		result, err := f.service.CreateIncome(ctx, f.owner, "list-intent-012345"+time.Duration(i).String(), input)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, result.ID)
	}
	if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('02',32),'hex') WHERE id=$1`, ids[0]); err != nil {
		t.Fatal(err)
	}
	// Archived references remain readable in history.
	if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, f.input.CategoryID); err != nil {
		t.Fatal(err)
	}
	transactions, err := reader.ListRecentTransactions(ctx, f.owner)
	if err != nil || len(transactions) != 20 || transactions[0].ID != ids[1] || transactions[19].ID != ids[20] {
		t.Fatalf("transactions=%#v err=%v", transactions, err)
	}
	first := transactions[0]
	if first.Type != "income" || first.AmountMinor != 100 || first.DestinationAccountName == nil || *first.DestinationAccountName != "Cash" || first.CategoryName == nil || first.Version != 1 || first.Note != nil || first.SourceAccountID != nil {
		t.Fatalf("first=%#v", first)
	}
	other := insertLedgerUser(t, f.migrator, "read_other")
	if _, err := application.NewOnboardingService(repo).CreateFirstAccount(ctx, other, application.CreateFirstAccountInput{Name: "Other", AccountType: "cash", TrackingStartDate: "2026-09-28"}); err != nil {
		t.Fatal(err)
	}
	empty, err := reader.ListRecentTransactions(ctx, other)
	if err != nil || len(empty) != 0 {
		t.Fatalf("cross owner=%#v err=%v", empty, err)
	}
	otherCategories, err := reader.ListActiveIncomeCategories(ctx, other)
	if err != nil || len(otherCategories) != len(categories) {
		t.Fatalf("other categories=%#v err=%v", otherCategories, err)
	}
	for _, a := range filtered {
		for _, b := range otherCategories {
			if a.ID == b.ID {
				t.Fatal("category owner leaked")
			}
		}
	}
}
