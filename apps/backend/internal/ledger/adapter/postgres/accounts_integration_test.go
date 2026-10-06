package postgres_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"

	"github.com/jackc/pgx/v5"
)

func TestAdditionalAccountRepositoryContract(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	ownerA := insertLedgerUser(t, migrator, "additional_a")
	ownerB := insertLedgerUser(t, migrator, "additional_b")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	first := application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0,
		TrackingStartDate: "2026-09-22",
	}
	if _, err := service.CreateAccount(context.Background(), ownerA, first); !errors.Is(err, application.ErrOnboardingRequired) {
		t.Fatalf("pre-onboarding create = %v", err)
	}
	assertTableCount(t, migrator, "accounts", 0)
	assertTableCount(t, migrator, "categories", 0)
	for _, owner := range []string{ownerA, ownerB} {
		if _, err := serviceOnboarding.CreateFirstAccount(context.Background(), owner, first); err != nil {
			t.Fatal(err)
		}
	}

	second := application.CreateAccountInput{
		Name: "  Cafe\u0301  ", AccountType: "bank", OpeningBalanceMinor: -125075,
		TrackingStartDate: "2026-09-21",
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := service.CreateAccount(context.Background(), ownerA, second)
			results <- err
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	var created, conflicted int
	for err := range results {
		switch {
		case err == nil:
			created++
		case errors.Is(err, application.ErrAccountNameConflict):
			conflicted++
		default:
			t.Fatalf("concurrent create = %v", err)
		}
	}
	if created != 1 || conflicted != 1 {
		t.Fatalf("created/conflicted = %d/%d; want 1/1", created, conflicted)
	}
	for _, name := range []string{"  CAFÉ  ", "cafe\u0301", " café "} {
		attempt := second
		attempt.Name = name
		if _, err := service.CreateAccount(context.Background(), ownerA, attempt); !errors.Is(err, application.ErrAccountNameConflict) {
			t.Fatalf("normalized duplicate %q = %v; want name conflict", name, err)
		}
		assertTableCount(t, migrator, "accounts", 3)
		assertTableCount(t, migrator, "categories", 36)
	}
	if _, err := service.CreateAccount(context.Background(), ownerA, application.CreateAccountInput{
		Name: "Wallet", AccountType: "e_wallet", OpeningBalanceMinor: 500,
		TrackingStartDate: "2026-09-20",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.CreateAccount(context.Background(), ownerB, second); err != nil {
		t.Fatalf("same name for other owner = %v", err)
	}

	accountsA, err := service.ListActiveAccounts(context.Background(), ownerA)
	if err != nil {
		t.Fatal(err)
	}
	accountsB, err := service.ListActiveAccounts(context.Background(), ownerB)
	if err != nil {
		t.Fatal(err)
	}
	if len(accountsA) != 3 || len(accountsB) != 2 ||
		!hasAccount(accountsA, "Café", -125075) || !hasAccount(accountsB, "Café", -125075) {
		t.Fatalf("owner account lists = %#v / %#v", accountsA, accountsB)
	}
	assertTableCount(t, migrator, "accounts", 5)
	assertTableCount(t, migrator, "categories", 36)
}

func TestAdditionalAccountFailureLeavesExistingData(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "additional_failure")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	if _, err := serviceOnboarding.CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0,
		TrackingStartDate: "2026-09-22",
	}); err != nil {
		t.Fatal(err)
	}

	_, err := service.CreateAccount(context.Background(), owner, application.CreateAccountInput{
		Name: " ", AccountType: "bank", OpeningBalanceMinor: 100,
		TrackingStartDate: "2026-02-30",
	})
	var validation *application.ValidationError
	if !errors.As(err, &validation) || len(validation.FieldErrors["name"]) == 0 ||
		len(validation.FieldErrors["trackingStartDate"]) == 0 {
		t.Fatalf("invalid additional account = %v; want name and date validation", err)
	}
	assertTableCount(t, migrator, "accounts", 1)
	assertTableCount(t, migrator, "categories", 18)

	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := migrator.Exec(`REVOKE INSERT ON TABLE accounts FROM ` + role); err != nil {
		t.Fatal(err)
	}
	if _, err := service.CreateAccount(context.Background(), owner, application.CreateAccountInput{
		Name: "Savings", AccountType: "bank", OpeningBalanceMinor: -125075,
		TrackingStartDate: "2026-09-21",
	}); err == nil {
		t.Fatal("additional account creation succeeded without INSERT privilege")
	}
	assertTableCount(t, migrator, "accounts", 1)
	assertTableCount(t, migrator, "categories", 18)
	accounts, err := service.ListActiveAccounts(context.Background(), owner)
	if err != nil {
		t.Fatal(err)
	}
	if len(accounts) != 1 || accounts[0].Name != "Cash" || accounts[0].BalanceMinor != 0 {
		t.Fatalf("accounts after failed insert = %#v", accounts)
	}
}

func hasAccount(accounts []application.AccountResult, name string, openingBalance int64) bool {
	for _, account := range accounts {
		if account.Name == name && account.OpeningBalanceMinor == openingBalance &&
			account.BalanceMinor == openingBalance && account.Version == 1 {
			return true
		}
	}
	return false
}
