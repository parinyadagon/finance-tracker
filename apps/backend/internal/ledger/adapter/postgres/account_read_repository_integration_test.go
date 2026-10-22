package postgres_test

import (
	"context"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestAccountReadRepositoryContract(t *testing.T) {
	t.Run("list active accounts in owner order", func(t *testing.T) {
		migrator, runtime := isolatedLedgerDatabase(t)
		firstUserID := insertLedgerUser(t, migrator, "reader_a")
		secondUserID := insertLedgerUser(t, migrator, "reader_b")
		repository := ledgerpostgres.NewRepository(runtime)
		service := application.NewAccountService(repository, repository)
		serviceOnboarding := application.NewOnboardingService(repository)

		created, err := serviceOnboarding.CreateFirstAccount(context.Background(), firstUserID, application.CreateFirstAccountInput{
			Name:                "Primary",
			AccountType:         "cash",
			OpeningBalanceMinor: -500,
			TrackingStartDate:   "2026-09-20",
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := serviceOnboarding.CreateFirstAccount(context.Background(), secondUserID, application.CreateFirstAccountInput{
			Name:                "Other user",
			AccountType:         "bank",
			OpeningBalanceMinor: 999,
			TrackingStartDate:   "2026-09-20",
		}); err != nil {
			t.Fatal(err)
		}
		if _, err := migrator.Exec(`INSERT INTO accounts
			(id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date, created_at)
			VALUES ('10000000-0000-0000-0000-000000000001', $1, 'Earlier', 'earlier', 'e_wallet', 250, '2026-09-01', '2026-01-01')`, firstUserID); err != nil {
			t.Fatal(err)
		}
		if _, err := migrator.Exec(`UPDATE accounts SET created_at = '2026-02-01' WHERE id = $1`, created.ID); err != nil {
			t.Fatal(err)
		}

		accounts, err := service.ListActiveAccounts(context.Background(), firstUserID)
		if err != nil {
			t.Fatal(err)
		}
		if len(accounts) != 2 || accounts[0].Name != "Earlier" || accounts[1].Name != "Primary" ||
			accounts[0].BalanceMinor != 250 || accounts[1].BalanceMinor != -500 {
			t.Fatalf("active accounts = %#v", accounts)
		}
		if _, err := migrator.Exec(`UPDATE accounts SET archived_at = now() WHERE id = $1`, created.ID); err != nil {
			t.Fatal(err)
		}
		accounts, err = service.ListActiveAccounts(context.Background(), firstUserID)
		if err != nil {
			t.Fatal(err)
		}
		if len(accounts) != 1 || accounts[0].Name != "Earlier" {
			t.Fatalf("accounts after archive = %#v", accounts)
		}
	})
}
