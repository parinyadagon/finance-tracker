package postgres_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestAccountEditRepositoryPersistsVersionAndBalance(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "account_edit")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	created, err := serviceOnboarding.CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{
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

func TestAccountEditRepositoryRejectsStaleAndCrossOwner(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	ownerA := insertLedgerUser(t, migrator, "edit_owner_a")
	ownerB := insertLedgerUser(t, migrator, "edit_owner_b")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	created, err := serviceOnboarding.CreateFirstAccount(context.Background(), ownerA, application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
	})
	if err != nil {
		t.Fatal(err)
	}
	input := application.UpdateAccountInput{CreateAccountInput: application.CreateAccountInput{
		Name: "Savings", AccountType: "bank", OpeningBalanceMinor: 100, TrackingStartDate: "2026-09-22",
	}, Version: 1}
	if _, err := service.UpdateAccount(context.Background(), ownerB, created.ID, input); !errors.Is(err, application.ErrAccountNotFound) {
		t.Fatalf("cross-owner edit = %v", err)
	}
	updated, err := service.UpdateAccount(context.Background(), ownerA, created.ID, input)
	if err != nil {
		t.Fatal(err)
	}
	input.Name = "Overwritten"
	_, err = service.UpdateAccount(context.Background(), ownerA, created.ID, input)
	var conflict *application.AccountConflictError
	if !errors.As(err, &conflict) || conflict.Current != updated {
		t.Fatalf("stale conflict = %v, current = %#v, want %#v", err, conflict, updated)
	}
	accounts, err := service.ListActiveAccounts(context.Background(), ownerA)
	if err != nil || len(accounts) != 1 || accounts[0] != updated {
		t.Fatalf("state after stale edit = %#v, %v", accounts, err)
	}
	if _, err := service.UpdateAccount(context.Background(), ownerA, "00000000-0000-0000-0000-000000000000", input); !errors.Is(err, application.ErrAccountNotFound) {
		t.Fatalf("missing account edit = %v", err)
	}
}

func TestAccountEditRepositoryLocksUsedOpeningFields(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "edit_used")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	created, err := serviceOnboarding.CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: -10, TrackingStartDate: "2026-09-21",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(`UPDATE accounts SET first_used_at = now() WHERE id = $1`, created.ID); err != nil {
		t.Fatal(err)
	}
	for _, input := range []application.CreateAccountInput{
		{Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21"},
		{Name: "Cash", AccountType: "cash", OpeningBalanceMinor: -10, TrackingStartDate: "2026-09-22"},
	} {
		_, err := service.UpdateAccount(context.Background(), owner, created.ID, application.UpdateAccountInput{
			CreateAccountInput: input, Version: 1,
		})
		var validation *application.ValidationError
		if !errors.As(err, &validation) {
			t.Fatalf("used opening field edit = %v", err)
		}
	}
	updated, err := service.UpdateAccount(context.Background(), owner, created.ID, application.UpdateAccountInput{
		CreateAccountInput: application.CreateAccountInput{
			Name: "Savings", AccountType: "bank", OpeningBalanceMinor: -10, TrackingStartDate: "2026-09-21",
		}, Version: 1,
	})
	if err != nil || updated.Version != 2 || updated.Name != "Savings" || updated.OpeningBalanceMinor != -10 {
		t.Fatalf("allowed used edit = %#v, %v", updated, err)
	}
}

func TestAccountEditRepositorySerializesConcurrentUpdates(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "edit_concurrent")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	created, err := serviceOnboarding.CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
	})
	if err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, name := range []string{"Savings", "Wallet"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := service.UpdateAccount(context.Background(), owner, created.ID, application.UpdateAccountInput{
				CreateAccountInput: application.CreateAccountInput{
					Name: name, AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
				}, Version: 1,
			})
			results <- err
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	var successes, conflicts int
	for err := range results {
		var conflict *application.AccountConflictError
		switch {
		case err == nil:
			successes++
		case errors.As(err, &conflict):
			conflicts++
			if conflict.Current.Version != 2 {
				t.Fatalf("conflict current = %#v", conflict.Current)
			}
		default:
			t.Fatalf("concurrent update = %v", err)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("successes/conflicts = %d/%d", successes, conflicts)
	}
}

func TestAccountEditRepositoryRejectsDuplicateAndInvalidWithoutVersionChange(t *testing.T) {
	migrator, runtime := isolatedLedgerDatabase(t)
	owner := insertLedgerUser(t, migrator, "edit_validation")
	repository := ledgerpostgres.NewRepository(runtime)
	service := application.NewAccountService(repository, repository)
	serviceOnboarding := application.NewOnboardingService(repository)
	first, err := serviceOnboarding.CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{
		Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.CreateAccount(context.Background(), owner, application.CreateAccountInput{
		Name: "Savings", AccountType: "bank", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
	}); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{" SAVINGS ", ""} {
		_, err := service.UpdateAccount(context.Background(), owner, first.ID, application.UpdateAccountInput{
			CreateAccountInput: application.CreateAccountInput{
				Name: name, AccountType: "cash", OpeningBalanceMinor: 100, TrackingStartDate: "2026-09-22",
			}, Version: 1,
		})
		if name == "" {
			var validation *application.ValidationError
			if !errors.As(err, &validation) {
				t.Fatalf("invalid name = %v", err)
			}
		} else if !errors.Is(err, application.ErrAccountNameConflict) {
			t.Fatalf("duplicate name = %v", err)
		}
		accounts, err := service.ListActiveAccounts(context.Background(), owner)
		if err != nil || len(accounts) != 2 || accounts[0] != first {
			t.Fatalf("account changed after failed edit = %#v, %v", accounts, err)
		}
	}
	if _, err := migrator.Exec(`UPDATE accounts SET archived_at = now() WHERE id = $1`, first.ID); err != nil {
		t.Fatal(err)
	}
	_, err = service.UpdateAccount(context.Background(), owner, first.ID, application.UpdateAccountInput{
		CreateAccountInput: application.CreateAccountInput{
			Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-21",
		}, Version: 1,
	})
	if !errors.Is(err, application.ErrAccountNotFound) {
		t.Fatalf("archived account edit = %v", err)
	}
}

func TestAccountEditRepositoryRollsBackUpdateAndCommitFailures(t *testing.T) {
	for _, stage := range []string{"update", "commit"} {
		t.Run(stage, func(t *testing.T) {
			migrator, runtime := isolatedLedgerDatabase(t)
			owner := insertLedgerUser(t, migrator, "edit_failure")
			repository := ledgerpostgres.NewRepository(runtime)
			onboarding := application.NewOnboardingService(repository)
			accounts := application.NewAccountService(repository, repository)
			ctx := context.Background()
			before, err := onboarding.CreateFirstAccount(ctx, owner, application.CreateFirstAccountInput{
				Name: "Cash", AccountType: "cash", OpeningBalanceMinor: -1000, TrackingStartDate: "2026-09-21",
			})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := migrator.Exec(`CREATE FUNCTION reject_account_edit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SECRET_ACCOUNT_FAILURE'; END $$`); err != nil {
				t.Fatal(err)
			}
			trigger := `CREATE TRIGGER reject_account_update BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION reject_account_edit()`
			wantError := "account update failed"
			if stage == "commit" {
				trigger = `CREATE CONSTRAINT TRIGGER reject_account_commit AFTER UPDATE ON accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_account_edit()`
				wantError = "ledger commit failed"
			}
			if _, err := migrator.Exec(trigger); err != nil {
				t.Fatal(err)
			}
			input := application.UpdateAccountInput{
				CreateAccountInput: application.CreateAccountInput{
					Name: "Changed", AccountType: "bank", OpeningBalanceMinor: 12300, TrackingStartDate: "2026-09-22",
				}, Version: before.Version,
			}
			result, err := accounts.UpdateAccount(ctx, owner, before.ID, input)
			if err == nil || err.Error() != wantError || result != (application.AccountResult{}) {
				t.Fatalf("result=%#v err=%v; want empty result and %q", result, err, wantError)
			}
			after, err := accounts.ListActiveAccounts(ctx, owner)
			if err != nil || len(after) != 1 || after[0] != before {
				t.Fatalf("account changed after failed %s: accounts=%#v err=%v", stage, after, err)
			}
			if _, err := migrator.Exec(`DROP FUNCTION reject_account_edit() CASCADE`); err != nil {
				t.Fatal(err)
			}
			retried, err := accounts.UpdateAccount(ctx, owner, before.ID, input)
			if err != nil || retried.ID != before.ID || retried.Version != before.Version+1 ||
				retried.Name != input.Name || retried.AccountType != input.AccountType ||
				retried.OpeningBalanceMinor != input.OpeningBalanceMinor || retried.BalanceMinor != input.OpeningBalanceMinor ||
				retried.TrackingStartDate != input.TrackingStartDate {
				t.Fatalf("retry after failed %s: result=%#v err=%v", stage, retried, err)
			}
		})
	}
}
