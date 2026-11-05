package postgres_test

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"github.com/jackc/pgx/v5/pgconn"
)

var freshLifecycleFaultError = errors.New("controlled lifecycle post-operation failure")

type freshLifecycleFault struct {
	*ledgerpostgres.Repository
	stage       string
	intercepted bool
}
type freshLifecycleFaultTx struct {
	application.AccountLifecycleTransaction
	fault *freshLifecycleFault
	reads int
}

func (f *freshLifecycleFault) WithinAccountLifecycle(ctx context.Context, fn func(application.AccountLifecycleTransaction) error) error {
	return f.Repository.WithinAccountLifecycle(ctx, func(tx application.AccountLifecycleTransaction) error {
		return fn(&freshLifecycleFaultTx{AccountLifecycleTransaction: tx, fault: f})
	})
}
func (tx *freshLifecycleFaultTx) SaveAccountLifecycle(ctx context.Context, account domain.FinancialAccount) error {
	if err := tx.AccountLifecycleTransaction.SaveAccountLifecycle(ctx, account); err != nil {
		return err
	}
	if tx.fault.stage == "post-write" {
		tx.fault.intercepted = true
		return freshLifecycleFaultError
	}
	return nil
}
func (tx *freshLifecycleFaultTx) DeleteAccount(ctx context.Context, owner domain.UserID, id domain.AccountID) error {
	if err := tx.AccountLifecycleTransaction.DeleteAccount(ctx, owner, id); err != nil {
		return err
	}
	if tx.fault.stage == "post-write" {
		tx.fault.intercepted = true
		return freshLifecycleFaultError
	}
	return nil
}
func (tx *freshLifecycleFaultTx) ReadManagedAccount(ctx context.Context, owner domain.UserID, id domain.AccountID, at time.Time) (application.ManagedAccountSnapshot, error) {
	result, err := tx.AccountLifecycleTransaction.ReadManagedAccount(ctx, owner, id, at)
	tx.reads++
	if err == nil && tx.fault.stage == "post-snapshot" && tx.reads == 2 {
		tx.fault.intercepted = true
		return application.ManagedAccountSnapshot{}, freshLifecycleFaultError
	}
	return result, err
}

func TestAccountLifecycleFreshRollbackAndReadBeforeRetry(t *testing.T) {
	for _, tc := range []struct{ operation, faultStage string }{
		{"unarchive", "post-write"}, {"unarchive", "post-snapshot"}, {"unarchive", "deferred-commit"},
		{"archived-metadata", "post-write"}, {"archived-metadata", "post-snapshot"}, {"archived-metadata", "deferred-commit"},
		{"delete", "post-write"}, {"delete", "deferred-commit"},
	} {
		t.Run(tc.operation+"/"+tc.faultStage, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			if _, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "fresh-rollback-seed-00001", f.incomeFixture.input); err != nil {
				t.Fatal(err)
			}
			version := int32(1)
			if tc.operation != "delete" {
				if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.other, 1, 200); err != nil {
					t.Fatal(err)
				}
				version = 2
			}
			before := freshLifecycleSnapshot(t, f)
			allowed := []string{"version", "updated_at", "archived_at"}
			if tc.operation == "archived-metadata" {
				allowed = []string{"version", "updated_at", "name", "name_normalized", "type"}
			}
			var immutableBefore string
			if err := f.migrator.Get(&immutableBefore, `SELECT (to_jsonb(a)-$2::text[])::text FROM accounts a WHERE id=$1`, f.other, allowed); err != nil {
				t.Fatal(err)
			}
			if tc.faultStage == "deferred-commit" {
				event := "UPDATE"
				if tc.operation == "delete" {
					event = "DELETE"
				}
				if _, err := f.migrator.Exec(`CREATE FUNCTION fresh_lifecycle_reject_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'controlled lifecycle deferred failure'; END $$; CREATE CONSTRAINT TRIGGER fresh_lifecycle_reject_commit AFTER ` + event + ` ON accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fresh_lifecycle_reject_commit()`); err != nil {
					t.Fatal(err)
				}
			}
			call := func(service *application.AccountLifecycleService, v int32) (application.ManagedAccountSnapshot, error) {
				switch tc.operation {
				case "unarchive":
					return service.UnarchiveAccount(ctx, f.owner, f.other, v)
				case "archived-metadata":
					return service.EditArchivedMetadata(ctx, f.owner, f.other, v, "Renamed bank", "e_wallet")
				default:
					return application.ManagedAccountSnapshot{}, service.DeleteAccount(ctx, f.owner, f.other, v)
				}
			}
			fault := &freshLifecycleFault{Repository: f.repo, stage: tc.faultStage}
			failed, err := call(application.NewAccountLifecycleService(fault), version)
			if err == nil || failed.Account.ID != "" {
				t.Fatalf("fault returned success %#v %v", failed, err)
			}
			if tc.faultStage == "deferred-commit" {
				var pg *pgconn.PgError
				if !errors.As(err, &pg) || pg.Code != "P0001" {
					t.Fatalf("expected actual PostgreSQL deferred COMMIT failure %v", err)
				}
			} else if !errors.Is(err, freshLifecycleFaultError) || !fault.intercepted {
				t.Fatalf("fault boundary was not reached %v", err)
			}
			if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
				t.Fatal("rollback changed owned accounts, markers, ledger rows or claims")
			}
			if tc.faultStage == "deferred-commit" {
				if _, err := f.migrator.Exec(`DROP TRIGGER fresh_lifecycle_reject_commit ON accounts; DROP FUNCTION fresh_lifecycle_reject_commit()`); err != nil {
					t.Fatal(err)
				}
			}
			latest := f.account(t, f.other)
			if latest.Version != version || latest.HasBeenUsed || latest.BalanceMinor != 200 {
				t.Fatalf("read after uncertain outcome %#v", latest)
			}
			retry, err := call(f.lifecycle, latest.Version)
			if err != nil {
				t.Fatal("separate retry after latest read", err)
			}
			after := freshLifecycleSnapshot(t, f)
			if tc.operation == "delete" {
				delete(before.Accounts, f.other)
				if !reflect.DeepEqual(before, after) {
					t.Fatal("Delete retry changed rows beyond target")
				}
				if _, err := call(f.lifecycle, latest.Version); !errors.Is(err, application.ErrAccountNotFound) {
					t.Fatalf("repeat Delete must report absence %v", err)
				}
			} else {
				if retry.Account.Version != version+1 || retry.Account.HasBeenUsed || retry.Account.BalanceMinor != 200 || retry.Account.OpeningBalanceMinor != 200 || retry.Account.TrackingStartDate != "2026-09-28" {
					t.Fatalf("retry representation %#v", retry)
				}
				if tc.operation == "unarchive" && retry.Account.Archived {
					t.Fatal("Unarchive retry remained archived")
				}
				if tc.operation == "archived-metadata" && (!retry.Account.Archived || retry.Account.Name != "Renamed bank" || retry.Account.AccountType != "e_wallet") {
					t.Fatal("metadata retry differs from intent")
				}
				var immutableAfter string
				if err := f.migrator.Get(&immutableAfter, `SELECT (to_jsonb(a)-$2::text[])::text FROM accounts a WHERE id=$1`, f.other, allowed); err != nil || immutableBefore != immutableAfter {
					t.Fatalf("retry changed preserved target columns %v", err)
				}
				beforeOther, afterOther := before.Accounts[f.input.AccountID], after.Accounts[f.input.AccountID]
				if beforeOther != afterOther || len(after.Accounts) != 2 || before.Categories != after.Categories || before.Transactions != after.Transactions || before.Claims != after.Claims {
					t.Fatal("retry changed unrelated owned rows")
				}
				_, err = call(f.lifecycle, version)
				var conflict *application.ManagedAccountConflictError
				if !errors.As(err, &conflict) || conflict.Reason != "version_changed" || conflict.Current.Account.Version != version+1 {
					t.Fatalf("stale retry accepted %v", err)
				}
				if tc.operation == "unarchive" {
					_, err = f.lifecycle.UnarchiveAccount(ctx, f.owner, f.other, version+1)
				} else {
					_, err = f.lifecycle.ArchiveAccount(ctx, f.owner, f.other, version+1, 200)
				}
				if err != nil {
					t.Fatal("desired-state no-op", err)
				}
			}
			if !reflect.DeepEqual(after, freshLifecycleSnapshot(t, f)) {
				t.Fatal("repeat/no-op changed owned rows")
			}
		})
	}
}
