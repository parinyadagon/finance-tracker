package postgres_test

import (
	"context"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestAccountEditRepositoryPersistsVersionAndBalance(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "account_edit")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewService(repository, repository)
	created, err := service.CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
	})
	if err != nil {
		t.Fatal(err)
	}
	updated, err := service.UpdateAccount(context.Background(), owner, created.ID, application.UpdateAccountInput{
		CreateAccountInput: application.CreateAccountInput{
			Name: "  Savings  ", AccountType: "bank", OpeningBalanceMinor: -125075,
			TrackingStartDate: "2026-09-22",
		},
		Version: created.Version,
	})
	if err != nil {
		t.Fatal(err)
	}
	accounts, err := service.ListActiveAccounts(context.Background(), owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(accounts) != 1 || accounts[0] != updated || updated.Name != "Savings" ||
		updated.AccountType != "bank" || updated.OpeningBalanceMinor != -125075 ||
		updated.BalanceMinor != -125075 || updated.TrackingStartDate != "2026-09-22" ||
		updated.Version != 2 {
		t.Fatalf("updated = %#v, listed = %#v", updated, accounts)
	}
	var advanced bool
	if err := migrator.Get(&advanced, `SELECT updated_at > created_at FROM accounts WHERE id = $1`, created.ID); err != nil || !advanced {
		t.Fatalf("updated_at advanced = %v, %v", advanced, err)
	}
}

func TestAccountEditRepositoryRejectsStaleAndCrossOwner(t *testing.T)   { t.Skip("next TDG cycle") }
func TestAccountEditRepositoryLocksUsedOpeningFields(t *testing.T)      { t.Skip("next TDG cycle") }
func TestAccountEditRepositorySerializesConcurrentUpdates(t *testing.T) { t.Skip("next TDG cycle") }
