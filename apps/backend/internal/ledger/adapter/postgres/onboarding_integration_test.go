package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"

	"github.com/jackc/pgx/v5"
	"github.com/jmoiron/sqlx"
)

func TestOnboardingRepositoryContract(t *testing.T) {
	t.Run("prepare categories idempotently under concurrency", func(t *testing.T) {
		migrator, runtime := isolatedLedgerDatabase(t)
		userID := insertLedgerUser(t, migrator, "prepare")
		service := application.NewOnboardingService(ledgerpostgres.NewRepository(runtime))

		const workers = 8
		start := make(chan struct{})
		errorsFound := make(chan error, workers)
		var wg sync.WaitGroup
		for range workers {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				if err := service.PrepareDefaultCategories(context.Background(), userID); err != nil {
					errorsFound <- err
				}
			}()
		}
		close(start)
		wg.Wait()
		close(errorsFound)
		for err := range errorsFound {
			t.Fatal(err)
		}

		var total, systemDefaults int
		if err := migrator.Get(&total, `SELECT count(*) FROM categories WHERE user_id = $1`, userID); err != nil {
			t.Fatal(err)
		}
		if err := migrator.Get(&systemDefaults, `SELECT count(*) FROM categories
			WHERE user_id = $1 AND is_system_default`, userID); err != nil {
			t.Fatal(err)
		}
		if total != 18 || systemDefaults != 2 {
			t.Fatalf("categories/system defaults = %d/%d; want 18/2", total, systemDefaults)
		}

		if _, err := migrator.Exec(`UPDATE categories SET color = '#737373'
			WHERE user_id = $1 AND type = 'income' AND name = 'เงินเดือน'`, userID); err != nil {
			t.Fatal(err)
		}
		if err := service.PrepareDefaultCategories(context.Background(), userID); err != nil {
			t.Fatal(err)
		}
		var color string
		if err := migrator.Get(&color, `SELECT color FROM categories
			WHERE user_id = $1 AND type = 'income' AND name = 'เงินเดือน'`, userID); err != nil {
			t.Fatal(err)
		}
		if color != "#737373" {
			t.Fatalf("retry reset customized color to %q", color)
		}
	})

	t.Run("complete onboarding once under concurrency", func(t *testing.T) {
		migrator, runtime := isolatedLedgerDatabase(t)
		userID := insertLedgerUser(t, migrator, "complete")
		service := application.NewOnboardingService(ledgerpostgres.NewRepository(runtime))
		input := application.CreateFirstAccountInput{
			Name:                "  Cafe\u0301  ",
			AccountType:         "bank",
			OpeningBalanceMinor: -125075,
			TrackingStartDate:   "2026-09-22",
		}

		const workers = 8
		start := make(chan struct{})
		errorsFound := make(chan error, workers)
		var succeeded atomic.Int32
		var conflicted atomic.Int32
		var wg sync.WaitGroup
		for range workers {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				result, err := service.CreateFirstAccount(context.Background(), userID, input)
				switch {
				case err == nil:
					if result.Name != "Café" || result.OpeningBalanceMinor != -125075 || result.BalanceMinor != -125075 {
						errorsFound <- fmt.Errorf("unexpected result: %#v", result)
						return
					}
					succeeded.Add(1)
				case errors.Is(err, application.ErrOnboardingAlreadyCompleted):
					conflicted.Add(1)
				default:
					errorsFound <- err
				}
			}()
		}
		close(start)
		wg.Wait()
		close(errorsFound)
		for err := range errorsFound {
			t.Fatal(err)
		}
		if succeeded.Load() != 1 || conflicted.Load() != workers-1 {
			t.Fatalf("success/conflict = %d/%d; want 1/%d", succeeded.Load(), conflicted.Load(), workers-1)
		}
		assertTableCount(t, migrator, "accounts", 1)
		assertTableCount(t, migrator, "categories", 18)
	})

	t.Run("round trip zero opening balance and tracking date with non-ISO database date style", func(t *testing.T) {
		migrator, runtime := isolatedLedgerDatabase(t)
		runtime.SetMaxOpenConns(1)
		if _, err := runtime.Exec(`SET DateStyle TO 'SQL, DMY'`); err != nil {
			t.Fatal(err)
		}
		userID := insertLedgerUser(t, migrator, "zero_balance")
		otherUserID := insertLedgerUser(t, migrator, "zero_balance_other")
		repository := ledgerpostgres.NewRepository(runtime)
		service := application.NewAccountService(repository, repository)
		serviceOnboarding := application.NewOnboardingService(repository)

		created, err := serviceOnboarding.CreateFirstAccount(context.Background(), userID, application.CreateFirstAccountInput{
			Name:                "Cash",
			AccountType:         "cash",
			OpeningBalanceMinor: 0,
			TrackingStartDate:   "2026-09-22",
		})
		if err != nil {
			t.Fatal(err)
		}
		if created.ID == "" || created.Name != "Cash" || created.AccountType != "cash" ||
			created.OpeningBalanceMinor != 0 || created.BalanceMinor != 0 ||
			created.TrackingStartDate != "2026-09-22" || created.Version != 1 {
			t.Fatalf("created account = %#v", created)
		}

		if _, err := serviceOnboarding.CreateFirstAccount(context.Background(), otherUserID, application.CreateFirstAccountInput{
			Name:                "Other user's cash",
			AccountType:         "cash",
			OpeningBalanceMinor: 500,
			TrackingStartDate:   "2026-09-21",
		}); err != nil {
			t.Fatal(err)
		}

		accounts, err := service.ListActiveAccounts(context.Background(), userID)
		if err != nil {
			t.Fatal(err)
		}
		if len(accounts) != 1 {
			t.Fatalf("active account count = %d; want 1", len(accounts))
		}
		account := accounts[0]
		if account.ID != created.ID || account.Name != "Cash" || account.AccountType != "cash" ||
			account.OpeningBalanceMinor != 0 || account.BalanceMinor != 0 ||
			account.TrackingStartDate != "2026-09-22" || account.Version != 1 {
			t.Fatalf("round-trip account = %#v", account)
		}
	})

	t.Run("roll back categories when account insert fails", func(t *testing.T) {
		migrator, runtime := isolatedLedgerDatabase(t)
		userID := insertLedgerUser(t, migrator, "rollback")
		role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
		if _, err := migrator.Exec(`REVOKE INSERT ON TABLE accounts FROM ` + role); err != nil {
			t.Fatal(err)
		}
		service := application.NewOnboardingService(ledgerpostgres.NewRepository(runtime))
		if _, err := service.CreateFirstAccount(context.Background(), userID, application.CreateFirstAccountInput{
			Name:                "Cash",
			AccountType:         "cash",
			OpeningBalanceMinor: 0,
			TrackingStartDate:   "2026-09-22",
		}); err == nil {
			t.Fatal("account creation succeeded without INSERT privilege")
		}
		assertTableCount(t, migrator, "accounts", 0)
		assertTableCount(t, migrator, "categories", 0)
	})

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

func TestOnboardingKeepsAccountsAndCategoriesWithinOwner(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	ownerA := insertLedgerUser(t, migrator, "owner_a")
	ownerB := insertLedgerUser(t, migrator, "owner_b")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)

	if err := serviceOnboarding.PrepareDefaultCategories(context.Background(), ownerA); err != nil {
		t.Fatal(err)
	}
	var aCategories, bCategories int
	if err := migrator.Get(&aCategories, `SELECT count(*) FROM categories WHERE user_id = $1`, ownerA); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Get(&bCategories, `SELECT count(*) FROM categories WHERE user_id = $1`, ownerB); err != nil {
		t.Fatal(err)
	}
	if aCategories != 18 || bCategories != 0 {
		t.Fatalf("categories before B preparation: A=%d B=%d; want 18/0", aCategories, bCategories)
	}
	if err := serviceOnboarding.PrepareDefaultCategories(context.Background(), ownerB); err != nil {
		t.Fatal(err)
	}
	if _, err := serviceOnboarding.CreateFirstAccount(context.Background(), ownerA, application.CreateFirstAccountInput{
		Name: "A cash", AccountType: "cash", OpeningBalanceMinor: -125075,
		TrackingStartDate: "2026-09-26",
	}); err != nil {
		t.Fatal(err)
	}
	if err := serviceOnboarding.PrepareDefaultCategories(context.Background(), ownerA); err != nil {
		t.Fatal(err)
	}
	for _, owner := range []string{ownerA, ownerB} {
		var categories int
		if err := migrator.Get(&categories, `SELECT count(*) FROM categories WHERE user_id = $1`, owner); err != nil {
			t.Fatal(err)
		}
		if categories != 18 {
			t.Fatalf("owner %s has %d categories; want 18", owner, categories)
		}
	}
	accountsA, err := service.ListActiveAccounts(context.Background(), ownerA)
	if err != nil {
		t.Fatal(err)
	}
	accountsB, err := service.ListActiveAccounts(context.Background(), ownerB)
	if err != nil {
		t.Fatal(err)
	}
	if len(accountsA) != 1 || accountsA[0].Name != "A cash" || accountsA[0].BalanceMinor != -125075 || len(accountsB) != 0 {
		t.Fatalf("owner account isolation failed: A=%#v B=%#v", accountsA, accountsB)
	}
}

func isolatedLedgerDatabase(t *testing.T) (*sqlx.DB, *sqlx.DB) {
	t.Helper()
	baseMigration := os.Getenv("TEST_MIGRATION_DATABASE_URL")
	baseRuntime := os.Getenv("TEST_DATABASE_URL")
	role := os.Getenv("TEST_DATABASE_RUNTIME_ROLE")
	if baseMigration == "" || baseRuntime == "" || role == "" {
		t.Skip("set TEST_MIGRATION_DATABASE_URL, TEST_DATABASE_URL and TEST_DATABASE_RUNTIME_ROLE")
	}
	admin, err := platformpostgres.Open(baseMigration)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("ft08b_%d_%d", os.Getpid(), time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(`CREATE SCHEMA ` + quoted); err != nil {
		admin.Close()
		t.Fatal(err)
	}
	var migrator, runtime *sqlx.DB
	t.Cleanup(func() {
		if runtime != nil {
			runtime.Close()
		}
		if migrator != nil {
			migrator.Close()
		}
		_, _ = admin.Exec(`DROP SCHEMA ` + quoted + ` CASCADE`)
		admin.Close()
	})
	setSearchPath := func(raw string) string {
		parsed, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		query := parsed.Query()
		query.Set("search_path", schema)
		parsed.RawQuery = query.Encode()
		return parsed.String()
	}
	migrator, err = platformpostgres.Open(setSearchPath(baseMigration))
	if err != nil {
		t.Fatal(err)
	}
	runtime, err = platformpostgres.Open(setSearchPath(baseRuntime))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := platformmigrations.New(migrator.DB, role).Up(context.Background()); err != nil {
		t.Fatal(err)
	}
	return migrator, runtime
}

func insertLedgerUser(t *testing.T, db *sqlx.DB, username string) string {
	t.Helper()
	var userID string
	if err := db.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ($1, $2, $2, '$argon2id$test') RETURNING id`, username, username+"@example.com"); err != nil {
		t.Fatal(err)
	}
	return userID
}

func assertTableCount(t *testing.T, db *sqlx.DB, table string, want int) {
	t.Helper()
	var got int
	if err := db.Get(&got, `SELECT count(*) FROM `+table); err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("%s rows = %d; want %d", table, got, want)
	}
}
