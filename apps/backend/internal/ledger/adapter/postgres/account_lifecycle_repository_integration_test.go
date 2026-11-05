package postgres_test

import (
	"context"
	"errors"
	"math"
	"reflect"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"github.com/jmoiron/sqlx"
)

type accountLifecycleFixture struct {
	reconciliationFixture
	lifecycle *application.AccountLifecycleService
	other     string
}

func newAccountLifecycleFixture(t *testing.T) accountLifecycleFixture {
	t.Helper()
	f := newReconciliationFixture(t)
	other, err := application.NewAccountService(f.repo, f.repo).CreateAccount(incomeContext(t), f.owner, application.CreateAccountInput{Name: "Bank", AccountType: "bank", OpeningBalanceMinor: 200, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	return accountLifecycleFixture{reconciliationFixture: f, lifecycle: application.NewAccountLifecycleService(f.repo), other: other.ID}
}

func (f accountLifecycleFixture) account(t *testing.T, id string) application.ManagedAccount {
	t.Helper()
	list, err := f.lifecycle.ListManagedAccounts(incomeContext(t), f.owner)
	if err != nil || list.AsOf.IsZero() {
		t.Fatalf("management snapshot %v", err)
	}
	for _, a := range list.Accounts {
		if a.ID == id {
			return a
		}
	}
	t.Fatalf("account missing %s", id)
	return application.ManagedAccount{}
}

func assertLifecycleField(t *testing.T, err error, field, code string) {
	t.Helper()
	var validation *application.ValidationError
	if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors[field], []string{code}) {
		t.Fatalf("want %s=%s got %v", field, code, err)
	}
}

func TestAccountLifecycleRoundTripConflictRenameAndPermanentUsage(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	created, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "ft18a-income-0123456789", f.incomeFixture.input)
	if err != nil {
		t.Fatal(err)
	}
	before := f.account(t, f.input.AccountID)
	var ledgerBefore, ledgerAfter string
	if err := f.migrator.Get(&ledgerBefore, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, created.ID); err != nil {
		t.Fatal(err)
	}
	archived, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -900)
	if err != nil || !archived.Account.Archived || archived.Account.Version != 2 || archived.Account.BalanceMinor != -900 || archived.Account.OpeningBalanceMinor != -1000 {
		t.Fatalf("archive %#v %v", archived, err)
	}
	active, err := application.NewAccountService(f.repo, f.repo).ListActiveAccounts(ctx, f.owner)
	if err := f.migrator.Get(&ledgerAfter, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, created.ID); err != nil || ledgerAfter != ledgerBefore {
		t.Fatalf("archive changed transaction identity/references %v", err)
	}
	if err != nil || len(active) != 1 || active[0].ID != f.other {
		t.Fatalf("active-only %#v %v", active, err)
	}
	_, err = f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -900)
	var conflict *application.ManagedAccountConflictError
	if !errors.As(err, &conflict) || conflict.Reason != "version_changed" || conflict.Current.Account.Version != 2 || !conflict.Current.Account.Archived {
		t.Fatalf("stale %v", err)
	}
	repeated, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 2, 0)
	if err != nil || repeated.Account != archived.Account {
		t.Fatalf("desired state repeat %#v %v", repeated, err)
	}
	var stamp time.Time
	if err := f.migrator.Get(&stamp, `SELECT updated_at FROM accounts WHERE id=$1`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	_, err = f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 2, -900)
	var same bool
	if e := f.migrator.Get(&same, `SELECT updated_at=$2 FROM accounts WHERE id=$1`, f.input.AccountID, stamp); e != nil || !same || err != nil {
		t.Fatalf("noop wrote %v %v", err, e)
	}
	_, err = application.NewAccountService(f.repo, f.repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: " CASH ", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal("archived name reuse", err)
	}
	_, err = f.lifecycle.UnarchiveAccount(ctx, f.owner, f.input.AccountID, 2)
	if !errors.Is(err, application.ErrAccountNameConflict) {
		t.Fatalf("name collision %v", err)
	}
	if a := f.account(t, f.input.AccountID); a.Version != 2 || !a.Archived {
		t.Fatal("collision changed account")
	}
	renamed, err := f.lifecycle.EditArchivedMetadata(ctx, f.owner, f.input.AccountID, 2, " Renamed ", "e_wallet")
	if err != nil || renamed.Account.Name != "Renamed" || renamed.Account.Version != 3 || !renamed.Account.HasBeenUsed || renamed.Account.OpeningBalanceMinor != -1000 || renamed.Account.TrackingStartDate != before.TrackingStartDate {
		t.Fatalf("rename %#v %v", renamed, err)
	}
	unarchived, err := f.lifecycle.UnarchiveAccount(ctx, f.owner, f.input.AccountID, 3)
	if err := f.migrator.Get(&ledgerAfter, `SELECT row_to_json(t)::text FROM transactions t WHERE id=$1`, created.ID); err != nil || ledgerAfter != ledgerBefore {
		t.Fatalf("unarchive changed transaction identity/references %v", err)
	}
	if err != nil || unarchived.Account.Archived || unarchived.Account.Version != 4 || unarchived.Account.BalanceMinor != -900 {
		t.Fatalf("unarchive %#v %v", unarchived, err)
	}
	_, err = application.NewAccountService(f.repo, f.repo).UpdateAccount(ctx, f.owner, f.input.AccountID, application.UpdateAccountInput{Version: 4, CreateAccountInput: application.CreateAccountInput{Name: "Renamed", AccountType: "e_wallet", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-28"}})
	assertLifecycleField(t, err, "openingBalanceMinor", "locked")
	if _, err := f.migrator.Exec(`UPDATE transactions SET destination_account_id=$2 WHERE id=$1`, created.ID, f.other); err != nil {
		t.Fatal(err)
	}
	assertLifecycleField(t, f.lifecycle.DeleteAccount(ctx, f.owner, f.input.AccountID, 4), "accountId", "used")
	if _, err := f.migrator.Exec(`DELETE FROM transactions WHERE id=$1`, created.ID); err != nil {
		t.Fatal(err)
	}
	assertLifecycleField(t, f.lifecycle.DeleteAccount(ctx, f.owner, f.input.AccountID, 4), "accountId", "used")
	_, err = application.NewAccountService(f.repo, f.repo).UpdateAccount(ctx, f.owner, f.input.AccountID, application.UpdateAccountInput{Version: 4, CreateAccountInput: application.CreateAccountInput{Name: "After purge", AccountType: "bank", OpeningBalanceMinor: -1000, TrackingStartDate: "2026-09-29"}})
	assertLifecycleField(t, err, "trackingStartDate", "locked")
	good, err := application.NewAccountService(f.repo, f.repo).UpdateAccount(ctx, f.owner, f.input.AccountID, application.UpdateAccountInput{Version: 4, CreateAccountInput: application.CreateAccountInput{Name: "After purge", AccountType: "bank", OpeningBalanceMinor: -1000, TrackingStartDate: "2026-09-28"}})
	if err != nil || good.Version != 5 || !good.HasBeenUsed {
		t.Fatal("postpurge metadata guard", err)
	}
}

func TestAccountLifecycleDeleteOwnershipReferencesOverflow(t *testing.T) {
	for _, retained := range []string{"none", "future", "soft-deleted"} {
		t.Run(retained, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			foreign := insertLedgerUser(t, f.migrator, "foreign")
			if err := f.lifecycle.DeleteAccount(ctx, foreign, f.other, 1); !errors.Is(err, application.ErrAccountNotFound) {
				t.Fatalf("foreign %v", err)
			}
			if err := f.lifecycle.DeleteAccount(ctx, f.owner, "00000000-0000-0000-0000-000000000000", 1); !errors.Is(err, application.ErrAccountNotFound) {
				t.Fatalf("missing %v", err)
			}
			if retained != "none" {
				var deleted any
				if retained == "soft-deleted" {
					deleted = time.Now().UTC()
				}
				if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at,deleted_at,undo_expires_at,undo_token_hash) VALUES(gen_random_uuid(),$1,'income',100,$2,$3,clock_timestamp()+interval '1 minute',$4::timestamptz,$4::timestamptz+interval '1 minute',CASE WHEN $4::timestamptz IS NULL THEN NULL ELSE decode(repeat('11',32),'hex') END)`, f.owner, f.other, f.incomeFixture.input.CategoryID, deleted); err != nil {
					t.Fatal(err)
				}
				assertLifecycleField(t, f.lifecycle.DeleteAccount(ctx, f.owner, f.other, 1), "accountId", "used")
				return
			}
			if err := f.lifecycle.DeleteAccount(ctx, f.owner, f.other, 1); err != nil {
				t.Fatal(err)
			}
			if err := f.lifecycle.DeleteAccount(ctx, f.owner, f.other, 1); !errors.Is(err, application.ErrAccountNotFound) {
				t.Fatalf("repeat absent %v", err)
			}
			assertLifecycleField(t, f.lifecycle.DeleteAccount(ctx, f.owner, f.input.AccountID, 1), "accountId", "last_active")
			_, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
			assertLifecycleField(t, err, "accountId", "last_active")
		})
	}
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	if _, err := f.migrator.Exec(`UPDATE accounts SET version=$2 WHERE id=$1`, f.input.AccountID, math.MaxInt32); err != nil {
		t.Fatal(err)
	}
	_, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, math.MaxInt32, -1000)
	assertLifecycleField(t, err, "version", "invalid")
	noop, err := f.lifecycle.UnarchiveAccount(ctx, f.owner, f.input.AccountID, math.MaxInt32)
	if err != nil || noop.Account.Version != math.MaxInt32 {
		t.Fatal("active max noop", err)
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=clock_timestamp() WHERE id=$1`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	noop, err = f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, math.MaxInt32, -1000)
	if err != nil || !noop.Account.Archived || noop.Account.Version != math.MaxInt32 {
		t.Fatal("archived max noop", err)
	}
	_, err = f.lifecycle.UnarchiveAccount(ctx, f.owner, f.input.AccountID, math.MaxInt32)
	assertLifecycleField(t, err, "version", "invalid")
}

type heldAccountLifecycle struct {
	*ledgerpostgres.Repository
	reached chan struct{}
	release chan struct{}
}

func (h *heldAccountLifecycle) WithinAccountLifecycle(ctx context.Context, fn func(application.AccountLifecycleTransaction) error) error {
	return h.Repository.WithinAccountLifecycle(ctx, func(tx application.AccountLifecycleTransaction) error {
		if err := fn(tx); err != nil {
			return err
		}
		close(h.reached)
		select {
		case <-h.release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	})
}

func awaitLifecycleBlock(t *testing.T, db *sqlx.DB, blockerName, waiterName string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var blocked bool
		if err := db.Get(&blocked, `SELECT EXISTS(SELECT 1 FROM pg_stat_activity b JOIN pg_stat_activity w ON b.pid=ANY(pg_blocking_pids(w.pid)) WHERE b.application_name=$1 AND w.application_name=$2 AND EXISTS(SELECT 1 FROM pg_locks WHERE pid=w.pid AND NOT granted))`, blockerName, waiterName); err != nil {
			t.Fatal(err)
		}
		if blocked {
			t.Log("distinct PostgreSQL actors observed at lock barrier")
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("expected actor lock wait not observed")
}

func awaitLifecycleReached(t *testing.T, ctx context.Context, reached <-chan struct{}, outcome <-chan error) {
	t.Helper()
	select {
	case <-reached:
	case err := <-outcome:
		t.Fatalf("writer failed before hold %v", err)
	case <-ctx.Done():
		t.Fatal("writer barrier timeout")
	}
}

func receiveLifecycleError(t *testing.T, ctx context.Context, outcome <-chan error) error {
	t.Helper()
	select {
	case err := <-outcome:
		return err
	case <-ctx.Done():
		t.Fatal("lifecycle deadlock/timeout")
		return ctx.Err()
	}
}

func TestAccountLifecycleLastActiveConcurrent(t *testing.T) {
	for _, pair := range [][2]string{{"archive", "archive"}, {"archive", "delete"}, {"delete", "delete"}} {
		t.Run(pair[0]+"-"+pair[1], func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			before := freshLifecycleSnapshot(t, f)
			firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "lifecycle_first")
			secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "lifecycle_second")
			hold := &heldAccountLifecycle{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
			defer func() {
				select {
				case <-hold.release:
				default:
					close(hold.release)
				}
			}()
			call := func(s *application.AccountLifecycleService, kind, id string, balance int64) error {
				if kind == "delete" {
					return s.DeleteAccount(ctx, f.owner, id, 1)
				}
				_, err := s.ArchiveAccount(ctx, f.owner, id, 1, balance)
				return err
			}
			first := make(chan error, 1)
			go func() { first <- call(application.NewAccountLifecycleService(hold), pair[0], f.input.AccountID, -1000) }()
			awaitLifecycleReached(t, ctx, hold.reached, first)
			second := make(chan error, 1)
			go func() { second <- call(application.NewAccountLifecycleService(secondRepo), pair[1], f.other, 200) }()
			awaitLifecycleBlock(t, f.migrator, firstName, secondName)
			close(hold.release)
			if err := receiveLifecycleError(t, ctx, first); err != nil {
				t.Fatal(err)
			}
			assertLifecycleField(t, receiveLifecycleError(t, ctx, second), "accountId", "last_active")
			var count int
			if err := f.migrator.Get(&count, `SELECT count(*) FROM accounts WHERE user_id=$1 AND archived_at IS NULL`, f.owner); err != nil || count != 1 {
				t.Fatalf("active count %d %v", count, err)
			}
			after := freshLifecycleSnapshot(t, f)
			if pair[0] == "archive" {
				var preserved bool
				if err := f.migrator.Get(&preserved, `SELECT version=2 AND archived_at IS NOT NULL AND (to_jsonb(a)-ARRAY['version','updated_at','archived_at'])=($2::jsonb-ARRAY['version','updated_at','archived_at']) FROM accounts a WHERE id=$1`, f.input.AccountID, before.Accounts[f.input.AccountID]); err != nil || !preserved {
					t.Fatalf("winning Archive changed columns beyond lifecycle state %v", err)
				}
				if a := f.account(t, f.input.AccountID); !a.Archived || a.HasBeenUsed || a.Version != 2 || a.BalanceMinor != -1000 {
					t.Fatalf("winning Archive financial state %#v", a)
				}
				delete(after.Accounts, f.input.AccountID)
			} else if _, exists := after.Accounts[f.input.AccountID]; exists {
				t.Fatal("winning Delete retained its target")
			}
			delete(before.Accounts, f.input.AccountID)
			if !reflect.DeepEqual(before, after) {
				t.Fatal("last-active loser changed its complete row or other owned rows")
			}
		})
	}
}

func TestAccountLifecycleConcurrentNameRecovery(t *testing.T) {
	for _, secondKind := range []string{"unarchive", "create"} {
		t.Run(secondKind, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			a, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
			if err != nil {
				t.Fatal(err)
			}
			b, err := application.NewAccountService(f.repo, f.repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Cash", AccountType: "cash", TrackingStartDate: "2026-09-28"})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, b.ID, 1, 0); err != nil {
				t.Fatal(err)
			}
			before := freshLifecycleSnapshot(t, f)
			firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "name_first")
			secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "name_second")
			hold := &heldAccountLifecycle{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
			defer func() {
				select {
				case <-hold.release:
				default:
					close(hold.release)
				}
			}()
			first := make(chan error, 1)
			go func() {
				_, err := application.NewAccountLifecycleService(hold).UnarchiveAccount(ctx, f.owner, a.Account.ID, 2)
				first <- err
			}()
			awaitLifecycleReached(t, ctx, hold.reached, first)
			second := make(chan error, 1)
			go func() {
				var err error
				if secondKind == "create" {
					_, err = application.NewAccountService(secondRepo, secondRepo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: " CASH ", AccountType: "cash", TrackingStartDate: "2026-09-28"})
				} else {
					_, err = application.NewAccountLifecycleService(secondRepo).UnarchiveAccount(ctx, f.owner, b.ID, 2)
				}
				second <- err
			}()
			awaitLifecycleBlock(t, f.migrator, firstName, secondName)
			close(hold.release)
			if err := receiveLifecycleError(t, ctx, first); err != nil {
				t.Fatal(err)
			}
			if err := receiveLifecycleError(t, ctx, second); !errors.Is(err, application.ErrAccountNameConflict) {
				t.Fatalf("name race %v", err)
			}
			if b := f.account(t, b.ID); !b.Archived || b.Version != 2 {
				t.Fatal("losing archived candidate changed")
			}
			var preserved bool
			if err := f.migrator.Get(&preserved, `SELECT version=3 AND archived_at IS NULL AND (to_jsonb(a)-ARRAY['version','updated_at','archived_at'])=($2::jsonb-ARRAY['version','updated_at','archived_at']) FROM accounts a WHERE id=$1`, a.Account.ID, before.Accounts[a.Account.ID]); err != nil || !preserved {
				t.Fatalf("winning Unarchive changed columns beyond lifecycle state %v", err)
			}
			if winner := f.account(t, a.Account.ID); winner.Archived || winner.HasBeenUsed || winner.Version != 3 || winner.BalanceMinor != -1000 {
				t.Fatalf("winning Unarchive financial state %#v", winner)
			}
			after := freshLifecycleSnapshot(t, f)
			delete(before.Accounts, a.Account.ID)
			delete(after.Accounts, a.Account.ID)
			if !reflect.DeepEqual(before, after) {
				t.Fatal("name-race loser changed its complete row, added an account or changed other owned rows")
			}
		})
	}
}

type accountLifecycleFault struct {
	*ledgerpostgres.Repository
	stage string
}
type accountLifecycleFaultTx struct {
	application.AccountLifecycleTransaction
	stage string
	reads int
}

func (f *accountLifecycleFault) WithinAccountLifecycle(ctx context.Context, fn func(application.AccountLifecycleTransaction) error) error {
	return f.Repository.WithinAccountLifecycle(ctx, func(tx application.AccountLifecycleTransaction) error {
		return fn(&accountLifecycleFaultTx{AccountLifecycleTransaction: tx, stage: f.stage})
	})
}
func (t *accountLifecycleFaultTx) SaveAccountLifecycle(ctx context.Context, a domain.FinancialAccount) error {
	if err := t.AccountLifecycleTransaction.SaveAccountLifecycle(ctx, a); err != nil {
		return err
	}
	if t.stage == "write" {
		return errors.New("synthetic postwrite failure")
	}
	return nil
}
func (t *accountLifecycleFaultTx) ReadManagedAccount(ctx context.Context, o domain.UserID, id domain.AccountID, at time.Time) (application.ManagedAccountSnapshot, error) {
	value, err := t.AccountLifecycleTransaction.ReadManagedAccount(ctx, o, id, at)
	t.reads++
	if err == nil && t.stage == "snapshot" && t.reads == 2 {
		return application.ManagedAccountSnapshot{}, errors.New("synthetic postwrite snapshot failure")
	}
	return value, err
}

func TestAccountLifecycleRollbackAndReadBeforeRetry(t *testing.T) {
	for _, stage := range []string{"write", "snapshot", "deferred-commit"} {
		t.Run(stage, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			if stage == "deferred-commit" {
				if _, err := f.migrator.Exec(`CREATE FUNCTION ft18a_fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic deferred failure'; END $$; CREATE CONSTRAINT TRIGGER ft18a_fail_commit AFTER UPDATE ON accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ft18a_fail_commit()`); err != nil {
					t.Fatal(err)
				}
			}
			fault := &accountLifecycleFault{Repository: f.repo, stage: stage}
			result, err := application.NewAccountLifecycleService(fault).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
			if err == nil || result.Account.ID != "" {
				t.Fatalf("fault returned success %#v %v", result, err)
			}
			current := f.account(t, f.input.AccountID)
			if current.Archived || current.Version != 1 || current.BalanceMinor != -1000 {
				t.Fatal("rollback changed state")
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			if stage == "deferred-commit" {
				if _, err := f.migrator.Exec(`DROP TRIGGER ft18a_fail_commit ON accounts; DROP FUNCTION ft18a_fail_commit()`); err != nil {
					t.Fatal(err)
				}
			}
			confirmed, err := f.lifecycle.ArchiveAccount(ctx, f.owner, current.ID, current.Version, current.BalanceMinor)
			if err != nil {
				t.Fatal(err)
			}
			latest := f.account(t, current.ID)
			if !latest.Archived || latest.Version != 2 || latest != confirmed.Account {
				t.Fatal("read after uncertain outcome did not reconcile")
			}
			_, err = f.lifecycle.ArchiveAccount(ctx, f.owner, current.ID, 1, -1000)
			var conflict *application.ManagedAccountConflictError
			if !errors.As(err, &conflict) {
				t.Fatal("blind stale retry accepted", err)
			}
			if _, err = f.lifecycle.ArchiveAccount(ctx, f.owner, current.ID, latest.Version, latest.BalanceMinor); err != nil {
				t.Fatal(err)
			}
			if f.account(t, current.ID).Version != 2 {
				t.Fatal("reconciled repeat bumped version")
			}
		})
	}
}

func TestAccountLifecycleReadSnapshotAndArchivedVirginDelete(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	if _, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "read-live-0123456789", f.incomeFixture.input); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"future", "deleted", "before-tracking"} {
		at := time.Now().Add(time.Minute)
		var deleted any
		if kind == "deleted" {
			at = f.now
			deleted = time.Now()
		}
		if kind == "before-tracking" {
			at = f.now.Add(-24 * time.Hour)
		}
		if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at,deleted_at,undo_expires_at,undo_token_hash) VALUES(gen_random_uuid(),$1,'income',123,$2,$3,$4,$5::timestamptz,$5::timestamptz+interval '1 minute',CASE WHEN $5::timestamptz IS NULL THEN NULL ELSE decode(repeat('22',32),'hex') END)`, f.owner, f.input.AccountID, f.incomeFixture.input.CategoryID, at, deleted); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -900); err != nil {
		t.Fatal(err)
	}
	list, err := f.lifecycle.ListManagedAccounts(ctx, f.owner)
	if err != nil || len(list.Accounts) != 2 || list.AsOf.IsZero() {
		t.Fatal("snapshot", err)
	}
	if f.account(t, f.input.AccountID).BalanceMinor != -900 || f.account(t, f.other).BalanceMinor != 200 {
		t.Fatal("literal balance oracle mismatch")
	}
	foreign := insertLedgerUser(t, f.migrator, "empty_owner")
	empty, err := f.lifecycle.ListManagedAccounts(ctx, foreign)
	if err != nil || len(empty.Accounts) != 0 || empty.AsOf.IsZero() {
		t.Fatal("foreign/empty snapshot", err)
	}
	if _, err := f.lifecycle.UnarchiveAccount(ctx, f.owner, f.input.AccountID, 2); err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.other, 1, 200); err != nil {
		t.Fatal(err)
	}
	if err := f.lifecycle.DeleteAccount(ctx, f.owner, f.other, 2); err != nil {
		t.Fatal("archived virgin deletion", err)
	}
}

func TestAccountLifecycleFiniteCutoffAfterWaitAndResponseReuse(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	blocker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.Exec(`SELECT id FROM accounts WHERE id=$1 FOR UPDATE`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	var at time.Time
	if err := f.migrator.Get(&at, `SELECT clock_timestamp()+interval '150 milliseconds'`); err != nil {
		t.Fatal(err)
	}
	if _, err := blocker.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at) VALUES(gen_random_uuid(),$1,'income',100,$2,$3,$4)`, f.owner, f.input.AccountID, f.incomeFixture.input.CategoryID, at); err != nil {
		t.Fatal(err)
	}
	out := make(chan error, 1)
	go func() { _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000); out <- err }()
	waitForIncomeLock(t, f.migrator, "accounts")
	for time.Now().Before(at.Add(10 * time.Millisecond)) {
		time.Sleep(5 * time.Millisecond)
	}
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	err = receiveLifecycleError(t, ctx, out)
	var conflict *application.ManagedAccountConflictError
	if !errors.As(err, &conflict) || conflict.Reason != "balance_changed" || conflict.Current.Account.BalanceMinor != -900 || conflict.Current.Account.Version != 1 || conflict.Current.AsOf.Before(at) {
		t.Fatalf("clock freshness %#v %v", conflict, err)
	}
	if f.account(t, f.input.AccountID).Archived {
		t.Fatal("stale acknowledgment archived")
	}
	var future time.Time
	if err := f.migrator.Get(&future, `SELECT clock_timestamp()+interval '250 milliseconds'`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at) VALUES(gen_random_uuid(),$1,'income',100,$2,$3,$4)`, f.owner, f.input.AccountID, f.incomeFixture.input.CategoryID, future); err != nil {
		t.Fatal(err)
	}
	delayed := &delayedAccountLifecycle{Repository: f.repo, until: future.Add(20 * time.Millisecond)}
	result, err := application.NewAccountLifecycleService(delayed).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -900)
	if err != nil || result.Account.BalanceMinor != -900 || !result.AsOf.Before(future) {
		t.Fatalf("response cutoff changed %#v %v", result, err)
	}
	if current := f.account(t, f.input.AccountID); current.BalanceMinor != -800 || !current.Archived {
		t.Fatal("later read must include elapsed future effect")
	}
}

type delayedAccountLifecycle struct {
	*ledgerpostgres.Repository
	until time.Time
}
type delayedAccountLifecycleTx struct {
	application.AccountLifecycleTransaction
	until time.Time
}

func (d *delayedAccountLifecycle) WithinAccountLifecycle(ctx context.Context, fn func(application.AccountLifecycleTransaction) error) error {
	return d.Repository.WithinAccountLifecycle(ctx, func(tx application.AccountLifecycleTransaction) error {
		return fn(&delayedAccountLifecycleTx{tx, d.until})
	})
}
func (d *delayedAccountLifecycleTx) SaveAccountLifecycle(ctx context.Context, a domain.FinancialAccount) error {
	if err := d.AccountLifecycleTransaction.SaveAccountLifecycle(ctx, a); err != nil {
		return err
	}
	timer := time.NewTimer(time.Until(d.until))
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func TestAccountLifecycleExplicitReadCommitted(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	f.runtime.SetMaxOpenConns(1)
	f.runtime.SetMaxIdleConns(1)
	if _, err := f.runtime.Exec(`SET default_transaction_isolation='repeatable read'`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`CREATE FUNCTION ft18a_isolation_check() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'incorrect isolation'; END IF; RETURN NEW; END $$; CREATE TRIGGER ft18a_isolation_check BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION ft18a_isolation_check()`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000); err != nil {
		t.Fatal("lifecycle did not override session isolation", err)
	}
}

type heldAccountLedgerWriter struct{ *heldReconciliationWriter }

func (h *heldAccountLedgerWriter) WithinExpenseTransaction(ctx context.Context, fn func(application.ExpenseTransaction) (bool, error)) error {
	return h.Repository.WithinExpenseTransaction(ctx, func(tx application.ExpenseTransaction) (bool, error) {
		commit, err := fn(tx)
		if err == nil && commit {
			err = h.hold(ctx)
		}
		return commit, err
	})
}

func TestAccountLifecycleLedgerWriterFirstFreshBalance(t *testing.T) {
	for _, kind := range []string{"income", "expense", "transfer", "edit", "move", "delete", "undo", "reconcile"} {
		t.Run(kind, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			base, effect := int64(-1000), int64(100)
			var id, token string
			transactionLifecycle := application.NewTransactionLifecycleService(f.repo, reconciliationTestTokens{})
			if kind == "edit" || kind == "move" || kind == "delete" || kind == "undo" {
				row, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "ft18a-base-0123456789", f.incomeFixture.input)
				if err != nil {
					t.Fatal(err)
				}
				id, base = row.ID, -900
				if kind == "undo" {
					deleted, err := transactionLifecycle.DeleteTransaction(ctx, f.owner, id, 1)
					if err != nil {
						t.Fatal(err)
					}
					token, base = deleted.UndoToken, -1000
				}
			}
			if kind == "expense" || kind == "transfer" || kind == "move" || kind == "delete" {
				effect = -100
			}
			writerRepo, writerName := reconciliationActor(t, f.reconciliationFixture, "ledger_first")
			readerRepo, readerName := reconciliationActor(t, f.reconciliationFixture, "archive_waiter")
			hold := &heldAccountLedgerWriter{&heldReconciliationWriter{Repository: writerRepo, reached: make(chan struct{}), release: make(chan struct{})}}
			defer hold.unblock()
			writer := make(chan error, 1)
			go func() {
				var err error
				switch kind {
				case "income":
					_, err = application.NewIncomeService(hold, func() time.Time { return f.now }).CreateIncome(ctx, f.owner, "ft18a-writer-0123456789", f.incomeFixture.input)
				case "expense":
					var category string
					err = f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner)
					if err == nil {
						_, err = application.NewExpenseService(hold, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "ft18a-writer-0123456789", application.CreateExpenseInput{SourceAccountID: f.input.AccountID, CategoryID: category, AmountMinor: 100, OccurredAt: f.now})
					}
				case "transfer":
					_, err = application.NewTransferService(hold, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "ft18a-writer-0123456789", application.CreateTransferInput{SourceAccountID: f.input.AccountID, DestinationAccountID: f.other, AmountMinor: 100, OccurredAt: f.now})
				case "edit", "move":
					dest, amount := f.input.AccountID, int64(200)
					if kind == "move" {
						dest, amount = f.other, 100
					}
					_, err = application.NewTransactionEditService(hold, f.repo, func() time.Time { return f.now }).UpdateTransaction(ctx, f.owner, id, application.UpdateTransactionInput{Type: "income", DestinationAccountID: dest, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: amount, OccurredAt: f.now, Version: 1})
				case "delete":
					_, err = application.NewTransactionLifecycleService(hold, reconciliationTestTokens{}).DeleteTransaction(ctx, f.owner, id, 1)
				case "undo":
					_, err = application.NewTransactionLifecycleService(hold, reconciliationTestTokens{}).UndoTransaction(ctx, f.owner, token)
				case "reconcile":
					_, err = application.NewReconciliationService(hold).Reconcile(ctx, f.owner, "ft18a-writer-0123456789", application.ReconcileInput{AccountID: f.input.AccountID, ActualBalanceMinor: -900, OccurredAt: f.now, Reason: "count"})
				}
				writer <- err
			}()
			awaitLifecycleReached(t, ctx, hold.reached, writer)
			reader := make(chan error, 1)
			go func() {
				_, err := application.NewAccountLifecycleService(readerRepo).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, base)
				reader <- err
			}()
			awaitLifecycleBlock(t, f.migrator, writerName, readerName)
			hold.unblock()
			if err := receiveLifecycleError(t, ctx, writer); err != nil {
				t.Fatal(err)
			}
			err := receiveLifecycleError(t, ctx, reader)
			var conflict *application.ManagedAccountConflictError
			if !errors.As(err, &conflict) || conflict.Reason != "balance_changed" || conflict.Current.Account.Version != 1 || conflict.Current.Account.BalanceMinor != base+effect || conflict.Current.Account.Archived {
				t.Fatalf("fresh %s expected=%d conflict=%#v err=%v", kind, base+effect, conflict, err)
			}
			if a := f.account(t, f.input.AccountID); a.Archived || a.Version != 1 || a.BalanceMinor != base+effect {
				t.Fatal("warning conflict wrote account")
			}
			confirmed, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, base+effect)
			if err != nil || confirmed.Account.BalanceMinor != base+effect || confirmed.Account.Version != 2 {
				t.Fatalf("fresh reconfirm %v", err)
			}
		})
	}
}

func TestAccountLifecycleWinsAgainstLedgerWriters(t *testing.T) {
	for _, kind := range []string{"income", "expense", "transfer", "reconcile", "edit", "delete", "undo"} {
		t.Run(kind, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			base, want := int64(-1000), int64(-1000)
			var id, token string
			if kind == "edit" || kind == "delete" || kind == "undo" {
				row, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "ft18a-setup-0123456789", f.incomeFixture.input)
				if err != nil {
					t.Fatal(err)
				}
				id, base, want = row.ID, -900, -900
				if kind == "undo" {
					deleted, err := application.NewTransactionLifecycleService(f.repo, reconciliationTestTokens{}).DeleteTransaction(ctx, f.owner, id, 1)
					if err != nil {
						t.Fatal(err)
					}
					token, base, want = deleted.UndoToken, -1000, -900
				}
				if kind == "edit" {
					want = -800
				}
				if kind == "delete" {
					want = -1000
				}
			}
			firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "archive_first")
			secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "ledger_waiter")
			hold := &heldAccountLifecycle{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
			defer func() {
				select {
				case <-hold.release:
				default:
					close(hold.release)
				}
			}()
			first := make(chan error, 1)
			go func() {
				_, err := application.NewAccountLifecycleService(hold).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, base)
				first <- err
			}()
			awaitLifecycleReached(t, ctx, hold.reached, first)
			second := make(chan error, 1)
			go func() {
				var err error
				switch kind {
				case "income":
					_, err = application.NewIncomeService(secondRepo, func() time.Time { return f.now }).CreateIncome(ctx, f.owner, "ft18a-after-0123456789", f.incomeFixture.input)
				case "expense":
					var category string
					err = f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner)
					if err == nil {
						_, err = application.NewExpenseService(secondRepo, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "ft18a-after-0123456789", application.CreateExpenseInput{SourceAccountID: f.input.AccountID, CategoryID: category, AmountMinor: 100, OccurredAt: f.now})
					}
				case "transfer":
					_, err = application.NewTransferService(secondRepo, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "ft18a-after-0123456789", application.CreateTransferInput{SourceAccountID: f.input.AccountID, DestinationAccountID: f.other, AmountMinor: 100, OccurredAt: f.now})
				case "reconcile":
					_, err = application.NewReconciliationService(secondRepo).Reconcile(ctx, f.owner, "ft18a-after-0123456789", f.input)
				case "edit":
					_, err = application.NewTransactionEditService(secondRepo, f.repo, func() time.Time { return f.now }).UpdateTransaction(ctx, f.owner, id, application.UpdateTransactionInput{Type: "income", DestinationAccountID: f.input.AccountID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 200, OccurredAt: f.now, Version: 1})
				case "delete":
					_, err = application.NewTransactionLifecycleService(secondRepo, reconciliationTestTokens{}).DeleteTransaction(ctx, f.owner, id, 1)
				case "undo":
					_, err = application.NewTransactionLifecycleService(secondRepo, reconciliationTestTokens{}).UndoTransaction(ctx, f.owner, token)
				}
				second <- err
			}()
			awaitLifecycleBlock(t, f.migrator, firstName, secondName)
			close(hold.release)
			if err := receiveLifecycleError(t, ctx, first); err != nil {
				t.Fatal(err)
			}
			err := receiveLifecycleError(t, ctx, second)
			if kind == "edit" || kind == "delete" || kind == "undo" {
				if err != nil {
					t.Fatal("existing archived references", err)
				}
			} else if kind == "income" || kind == "expense" {
				if !errors.Is(err, application.ErrAccountNotFound) {
					t.Fatalf("new archived account must be absent %v", err)
				}
			} else {
				field := "accountId"
				if kind == "income" {
					field = "destinationAccountId"
				}
				if kind == "expense" || kind == "transfer" {
					field = "sourceAccountId"
				}
				var validation *application.ValidationError
				if !errors.As(err, &validation) || len(validation.FieldErrors[field]) == 0 {
					t.Fatalf("new archived reference %v", err)
				}
			}
			if a := f.account(t, f.input.AccountID); !a.Archived || a.Version != 2 || a.BalanceMinor != want {
				t.Fatalf("serial lifecycle-first oracle %#v want %d", a, want)
			}
		})
	}
}

func TestAccountLifecycleFirstUseDeleteBothOrders(t *testing.T) {
	for _, winner := range []string{"ledger", "delete"} {
		t.Run(winner, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "first_use_winner")
			secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "first_use_waiter")
			first := make(chan error, 1)
			second := make(chan error, 1)
			if winner == "ledger" {
				hold := &heldReconciliationWriter{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
				defer hold.unblock()
				go func() {
					_, err := application.NewIncomeService(hold, func() time.Time { return f.now }).CreateIncome(ctx, f.owner, "ft18a-firstuse-0123456789", f.incomeFixture.input)
					first <- err
				}()
				awaitLifecycleReached(t, ctx, hold.reached, first)
				go func() {
					second <- application.NewAccountLifecycleService(secondRepo).DeleteAccount(ctx, f.owner, f.input.AccountID, 1)
				}()
				awaitLifecycleBlock(t, f.migrator, firstName, secondName)
				hold.unblock()
				if err := receiveLifecycleError(t, ctx, first); err != nil {
					t.Fatal(err)
				}
				assertLifecycleField(t, receiveLifecycleError(t, ctx, second), "accountId", "used")
				if a := f.account(t, f.input.AccountID); !a.HasBeenUsed || a.BalanceMinor != -900 {
					t.Fatal("first use lost")
				}
			} else {
				hold := &heldAccountLifecycle{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
				defer func() {
					select {
					case <-hold.release:
					default:
						close(hold.release)
					}
				}()
				go func() {
					first <- application.NewAccountLifecycleService(hold).DeleteAccount(ctx, f.owner, f.input.AccountID, 1)
				}()
				awaitLifecycleReached(t, ctx, hold.reached, first)
				go func() {
					_, err := application.NewIncomeService(secondRepo, func() time.Time { return f.now }).CreateIncome(ctx, f.owner, "ft18a-firstuse-0123456789", f.incomeFixture.input)
					second <- err
				}()
				awaitLifecycleBlock(t, f.migrator, firstName, secondName)
				close(hold.release)
				if err := receiveLifecycleError(t, ctx, first); err != nil {
					t.Fatal(err)
				}
				if err := receiveLifecycleError(t, ctx, second); !errors.Is(err, application.ErrAccountNotFound) {
					t.Fatalf("deleted first-use target %v", err)
				}
				assertTableCount(t, f.migrator, "transactions", 0)
				assertTableCount(t, f.migrator, "idempotency_records", 0)
			}
		})
	}
}

type holdAfterLifecycleLocks struct {
	*ledgerpostgres.Repository
	reached chan struct{}
	release chan struct{}
}
type holdAfterLifecycleLocksTx struct {
	application.AccountLifecycleTransaction
	reached chan struct{}
	release chan struct{}
}

func (h *holdAfterLifecycleLocks) WithinAccountLifecycle(ctx context.Context, fn func(application.AccountLifecycleTransaction) error) error {
	return h.Repository.WithinAccountLifecycle(ctx, func(tx application.AccountLifecycleTransaction) error {
		return fn(&holdAfterLifecycleLocksTx{tx, h.reached, h.release})
	})
}
func (h *holdAfterLifecycleLocksTx) LockLifecycleAccounts(ctx context.Context, o domain.UserID, id domain.AccountID) error {
	if err := h.AccountLifecycleTransaction.LockLifecycleAccounts(ctx, o, id); err != nil {
		return err
	}
	close(h.reached)
	select {
	case <-h.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func TestAccountLifecycleFreshMembershipAfterOwnerFence(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	low, high := "00000000-0000-0000-0000-000000000001", "ffffffff-ffff-ffff-ffff-ffffffffffff"
	if _, err := f.migrator.Exec(`UPDATE accounts SET id=$2 WHERE id=$1`, f.input.AccountID, low); err != nil {
		t.Fatal(err)
	}
	f.input.AccountID = low
	f.incomeFixture.input.DestinationAccountID = low
	if _, err := f.migrator.Exec(`UPDATE accounts SET id=$2 WHERE id=$1`, f.other, high); err != nil {
		t.Fatal(err)
	}
	f.other = high
	third, err := application.NewAccountService(f.repo, f.repo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Membership transfer", AccountType: "bank", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, low, 1, -1000); err != nil {
		t.Fatal(err)
	}
	holderRepo, holderName := reconciliationActor(t, f.reconciliationFixture, "membership_holder")
	waiterRepo, waiterName := reconciliationActor(t, f.reconciliationFixture, "membership_waiter")
	editRepo, editName := reconciliationActor(t, f.reconciliationFixture, "low_id_editor")
	transferRepo, transferName := reconciliationActor(t, f.reconciliationFixture, "low_id_transfer")
	holder := &heldAccountLifecycle{Repository: holderRepo, reached: make(chan struct{}), release: make(chan struct{})}
	defer func() {
		select {
		case <-holder.release:
		default:
			close(holder.release)
		}
	}()
	holderOut := make(chan error, 1)
	go func() {
		_, err := application.NewAccountLifecycleService(holder).UnarchiveAccount(ctx, f.owner, low, 2)
		holderOut <- err
	}()
	awaitLifecycleReached(t, ctx, holder.reached, holderOut)
	waiter := &holdAfterLifecycleLocks{Repository: waiterRepo, reached: make(chan struct{}), release: make(chan struct{})}
	defer func() {
		select {
		case <-waiter.release:
		default:
			close(waiter.release)
		}
	}()
	waiterOut := make(chan error, 1)
	go func() {
		_, err := application.NewAccountLifecycleService(waiter).ArchiveAccount(ctx, f.owner, high, 1, 200)
		waiterOut <- err
	}()
	awaitLifecycleBlock(t, f.migrator, holderName, waiterName)
	close(holder.release)
	if err := receiveLifecycleError(t, ctx, holderOut); err != nil {
		t.Fatal(err)
	}
	awaitLifecycleReached(t, ctx, waiter.reached, waiterOut)
	editor := make(chan error, 1)
	go func() {
		_, err := application.NewAccountService(editRepo, editRepo).UpdateAccount(ctx, f.owner, low, application.UpdateAccountInput{Version: 3, CreateAccountInput: application.CreateAccountInput{Name: "Low", AccountType: "cash", OpeningBalanceMinor: -1000, TrackingStartDate: "2026-09-28"}})
		editor <- err
	}()
	awaitLifecycleBlock(t, f.migrator, waiterName, editName)
	transferOut := make(chan error, 1)
	go func() {
		_, err := application.NewTransferService(transferRepo, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "ft18a-membership-transfer", application.CreateTransferInput{SourceAccountID: low, DestinationAccountID: third.ID, AmountMinor: 100, OccurredAt: f.now})
		transferOut <- err
	}()
	awaitLifecycleBlock(t, f.migrator, editName, transferName)
	close(waiter.release)
	if err := receiveLifecycleError(t, ctx, waiterOut); err != nil {
		t.Fatal(err)
	}
	if err := receiveLifecycleError(t, ctx, editor); err != nil {
		t.Fatal(err)
	}
	if err := receiveLifecycleError(t, ctx, transferOut); err != nil {
		t.Fatal("membership transfer deadlocked or lost reference", err)
	}
	if a := f.account(t, low); a.Archived || a.Version != 4 {
		t.Fatal("fresh low membership not retained")
	}
	if a := f.account(t, high); !a.Archived {
		t.Fatal("high target not archived")
	}
	if f.account(t, low).BalanceMinor != -1100 || f.account(t, third.ID).BalanceMinor != 100 {
		t.Fatal("low-ID transfer literal oracle")
	}
}

func TestAccountLifecycleArchivedHistoryAllTypesAndOriginalReferenceSet(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	accounts := application.NewAccountService(f.repo, f.repo)
	third, err := accounts.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Third", AccountType: "bank", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	fourth, err := accounts.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Fourth", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	income, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "ft18a-history-income", f.incomeFixture.input)
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	expense, err := application.NewExpenseService(f.repo, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "ft18a-history-expense", application.CreateExpenseInput{SourceAccountID: f.input.AccountID, CategoryID: category, AmountMinor: 25, OccurredAt: f.now})
	if err != nil {
		t.Fatal(err)
	}
	transfer, err := application.NewTransferService(f.repo, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "ft18a-history-transfer", application.CreateTransferInput{SourceAccountID: f.input.AccountID, DestinationAccountID: f.other, AmountMinor: 50, OccurredAt: f.now})
	if err != nil {
		t.Fatal(err)
	}
	reconciled, err := f.service.Reconcile(ctx, f.owner, "ft18a-history-reconcile", application.ReconcileInput{AccountID: f.input.AccountID, ActualBalanceMinor: -1000, OccurredAt: f.now, Reason: "count"})
	if err != nil {
		t.Fatal(err)
	}
	adjustment, ok := reconciled.Adjustment()
	if !ok {
		t.Fatal("expected -25 adjustment")
	}
	for _, a := range []struct {
		id      string
		balance int64
	}{{f.input.AccountID, -1000}, {f.other, 250}, {fourth.ID, 0}} {
		if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, a.id, 1, a.balance); err != nil {
			t.Fatal(err)
		}
	}
	edits := application.NewTransactionEditService(f.repo, f.repo, func() time.Time { return f.now })
	for _, kind := range []string{"income", "expense"} {
		preferences, err := application.NewFormPreferencesService(f.repo).ReadFormPreferences(ctx, f.owner, kind)
		if err != nil || preferences.LastAccountID != nil {
			t.Fatalf("archived %s preference leaked %#v %v", kind, preferences, err)
		}
	}
	updatedIncome, err := edits.UpdateTransaction(ctx, f.owner, income.ID, application.UpdateTransactionInput{Type: "income", DestinationAccountID: f.input.AccountID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 110, OccurredAt: f.now, Version: 1})
	if err != nil || updatedIncome.Version != 2 {
		t.Fatal("original archived Income", err)
	}
	_, err = edits.UpdateTransaction(ctx, f.owner, expense.ID, application.UpdateTransactionInput{Type: "expense", SourceAccountID: f.input.AccountID, CategoryID: category, AmountMinor: 30, OccurredAt: f.now, Version: 1})
	if err != nil {
		t.Fatal("original archived Expense", err)
	}
	_, err = edits.UpdateTransaction(ctx, f.owner, transfer.ID, application.UpdateTransactionInput{Type: "transfer", SourceAccountID: f.other, DestinationAccountID: f.input.AccountID, AmountMinor: 50, OccurredAt: f.now, Version: 1})
	if err != nil {
		t.Fatal("original Transfer role swap", err)
	}
	_, err = edits.UpdateAdjustmentReason(ctx, f.owner, adjustment.ID, application.UpdateAdjustmentReasonInput{Version: 1, Reason: " new count "})
	if err != nil {
		t.Fatal("archived Adjustment reason", err)
	}
	if f.account(t, f.input.AccountID).BalanceMinor != -895 || f.account(t, f.other).BalanceMinor != 150 {
		t.Fatal("independent historical money oracle")
	}
	transactions := application.NewTransactionLifecycleService(f.repo, reconciliationTestTokens{})
	for _, tc := range []struct {
		id                 string
		withoutA, withoutB int64
	}{{income.ID, -1005, 150}, {expense.ID, -865, 150}, {transfer.ID, -945, 200}, {adjustment.ID, -870, 150}} {
		deleted, err := transactions.DeleteTransaction(ctx, f.owner, tc.id, 2)
		if err != nil {
			t.Fatal("archived delete", err)
		}
		if f.account(t, f.input.AccountID).BalanceMinor != tc.withoutA || f.account(t, f.other).BalanceMinor != tc.withoutB {
			t.Fatalf("independent delete oracle %s", tc.id)
		}
		if _, err := transactions.UndoTransaction(ctx, f.owner, deleted.UndoToken); err != nil {
			t.Fatal("archived Undo", err)
		}
		if f.account(t, f.input.AccountID).BalanceMinor != -895 || f.account(t, f.other).BalanceMinor != 150 {
			t.Fatal("independent Undo oracle")
		}
	}
	_, err = edits.UpdateTransaction(ctx, f.owner, income.ID, application.UpdateTransactionInput{Type: "income", DestinationAccountID: fourth.ID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 110, OccurredAt: f.now, Version: 4})
	var validation *application.ValidationError
	if !errors.As(err, &validation) {
		t.Fatal("new archived reference accepted", err)
	}
	moved, err := edits.UpdateTransaction(ctx, f.owner, income.ID, application.UpdateTransactionInput{Type: "income", DestinationAccountID: third.ID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 110, OccurredAt: f.now, Version: 4})
	if err != nil || moved.Version != 5 {
		t.Fatal("move to active", err)
	}
	_, err = edits.UpdateTransaction(ctx, f.owner, income.ID, application.UpdateTransactionInput{Type: "income", DestinationAccountID: f.input.AccountID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 110, OccurredAt: f.now, Version: 5})
	if !errors.As(err, &validation) {
		t.Fatal("former archived reference reintroduced", err)
	}
	if f.account(t, f.input.AccountID).BalanceMinor != -1005 || f.account(t, third.ID).BalanceMinor != 110 {
		t.Fatal("move oracle")
	}
	assertLifecycleField(t, f.lifecycle.DeleteAccount(ctx, f.owner, f.input.AccountID, 2), "accountId", "used")
}
