package postgres_test

import (
	"context"
	"errors"
	"math"
	"os"
	"reflect"
	"sync"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
)

type editFixture struct {
	incomeFixture
	edits *application.TransactionEditService
	id    string
	input application.UpdateTransactionInput
}

func TestTransactionEditRepositorySharesCreateLockAndChecksCommittedBalance(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	accountID := f.input.SourceAccountID
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, accountID, int64(math.MaxInt64-200)); err != nil {
		t.Fatal(err)
	}
	inserted, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	t.Cleanup(func() { once.Do(func() { close(release) }) })
	leader := application.NewIncomeService(&observedIncomeUOW{base: ledgerpostgres.NewRepository(f.runtime), afterInsert: func() error {
		close(inserted)
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}}, func() time.Time { return f.now })
	createInput := f.incomeFixture.input
	createInput.DestinationAccountID = accountID
	created := startIncome(ctx, leader, f.owner, "create-during-edit-012345", createInput)
	select {
	case <-inserted:
	case <-ctx.Done():
		t.Fatal("create did not reach its write")
	}
	input := application.UpdateTransactionInput{Type: "income", DestinationAccountID: accountID, CategoryID: createInput.CategoryID, AmountMinor: 150, OccurredAt: f.now, Version: 1}
	edited := make(chan error, 1)
	go func() {
		_, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, input)
		edited <- err
	}()
	waitForIncomeLock(t, f.migrator, "accounts")
	once.Do(func() { close(release) })
	if outcome := receiveIncome(t, created); outcome.err != nil {
		t.Fatal(outcome.err)
	}
	select {
	case err := <-edited:
		var validation *application.ValidationError
		if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 {
			t.Fatalf("edit must see the committed create and reject overflow: %v", err)
		}
	case <-ctx.Done():
		t.Fatal("edit did not finish")
	}
	read, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
	if err != nil || read.Version != 1 || read.DestinationAccountID == nil || *read.DestinationAccountID != f.incomeFixture.input.DestinationAccountID {
		t.Fatalf("edit rollback=%#v err=%v", read, err)
	}
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range accounts {
		want := int64(-900)
		if a.ID == accountID {
			want = math.MaxInt64 - 100
		}
		if a.BalanceMinor != want {
			t.Fatalf("account=%#v want=%d", a, want)
		}
	}
	assertTableCount(t, f.migrator, "transactions", 2)
	assertTableCount(t, f.migrator, "idempotency_records", 2)
}

func TestTransactionEditRepositoryRollbackAfterWriteOrCommitFailure(t *testing.T) {
	for _, stage := range []string{"markers", "commit"} {
		t.Run(stage, func(t *testing.T) {
			f := newEditFixture(t)
			ctx := context.Background()
			before, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := f.migrator.Exec(`CREATE FUNCTION reject_edit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SECRET_FAILURE'; END $$`); err != nil {
				t.Fatal(err)
			}
			trigger := `CREATE TRIGGER reject_edit_markers BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION reject_edit()`
			if stage == "commit" {
				trigger = `CREATE CONSTRAINT TRIGGER reject_edit_commit AFTER UPDATE ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_edit()`
			}
			if _, err := f.migrator.Exec(trigger); err != nil {
				t.Fatal(err)
			}
			result, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, f.input)
			if err == nil || result.ID != "" {
				t.Fatalf("result=%#v err=%v", result, err)
			}
			after, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
			if err != nil || !reflect.DeepEqual(before, after) {
				t.Fatalf("after=%#v err=%v", after, err)
			}
			var untouched bool
			if err := f.migrator.Get(&untouched, `SELECT first_used_at IS NULL FROM accounts WHERE id=$1`, f.input.SourceAccountID); err != nil || !untouched {
				t.Fatalf("markers changed: %v %v", untouched, err)
			}
		})
	}
}

func TestTransactionEditRepositoryRetainsArchivesAndCreationReplay(t *testing.T) {
	f := newEditFixture(t)
	ctx := context.Background()
	old := f.incomeFixture.input
	if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE id=$1`, old.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, old.CategoryID); err != nil {
		t.Fatal(err)
	}
	input := application.UpdateTransactionInput{Type: "income", DestinationAccountID: old.DestinationAccountID, CategoryID: old.CategoryID, AmountMinor: 200, OccurredAt: f.now, Version: 1}
	r, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, input)
	if err != nil || r.Version != 2 || !r.DestinationAccountArchived || !r.CategoryArchived || r.DestinationAccountName == nil || r.CategoryName == nil {
		t.Fatalf("retained=%#v err=%v", r, err)
	}
	f.input.Version = 2
	r, err = f.edits.UpdateTransaction(ctx, f.owner, f.id, f.input)
	if err != nil || r.Version != 3 || r.SourceAccountArchived || r.CategoryArchived {
		t.Fatalf("move=%#v err=%v", r, err)
	}
	replay, err := f.service.CreateIncome(ctx, f.owner, "edit-original-0123456789", old)
	if err != nil || replay.ID != f.id || replay.Version != 1 {
		t.Fatalf("creation replay=%#v err=%v", replay, err)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
}

func TestTransactionEditRepositoryChecksAllInstantsAndOldAccount(t *testing.T) {
	for _, mode := range []string{"move account", "move time"} {
		t.Run(mode, func(t *testing.T) {
			f := newEditFixture(t)
			old := f.incomeFixture.input
			if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2 WHERE id=$1`, old.DestinationAccountID, int64(math.MinInt64+100)); err != nil {
				t.Fatal(err)
			}
			if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,category_id,occurred_at)
 VALUES(gen_random_uuid(),$1,'expense',150,$2,$3,$4)`, f.owner, old.DestinationAccountID, f.input.CategoryID, f.now.Add(time.Minute)); err != nil {
				t.Fatal(err)
			}
			input := f.input
			if mode == "move time" {
				input = application.UpdateTransactionInput{Type: "income", DestinationAccountID: old.DestinationAccountID, CategoryID: old.CategoryID, AmountMinor: 100, OccurredAt: f.now.Add(2 * time.Minute), Version: 1}
			}
			_, err := f.edits.UpdateTransaction(context.Background(), f.owner, f.id, input)
			var validation *application.ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 {
				t.Fatalf("range error=%v", err)
			}
			r, err := f.edits.ReadTransaction(context.Background(), f.owner, f.id)
			if err != nil || r.Version != 1 || !r.OccurredAt.Equal(f.now) {
				t.Fatalf("rollback=%#v err=%v", r, err)
			}
		})
	}
}

func TestTransactionEditRuntimeGrantsOnlyEditableColumns(t *testing.T) {
	f := newEditFixture(t)
	role := os.Getenv("TEST_DATABASE_RUNTIME_ROLE")
	for _, column := range []string{"type", "amount_minor", "source_account_id", "destination_account_id", "category_id", "note", "occurred_at", "version", "updated_at", "id", "user_id", "created_at", "deleted_at", "undo_expires_at", "undo_token_hash"} {
		want := column != "id" && column != "user_id" && column != "created_at" && column != "deleted_at" && column != "undo_expires_at" && column != "undo_token_hash"
		var allowed bool
		if err := f.migrator.Get(&allowed, `SELECT has_column_privilege($1,current_schema()||'.transactions',$2,'UPDATE')`, role, column); err != nil || allowed != want {
			t.Fatalf("column=%s allowed=%v err=%v", column, allowed, err)
		}
	}
}

func TestTransactionEditRepositoryConcurrentVersionWinsOnce(t *testing.T) {
	f := newEditFixture(t)
	start := make(chan struct{})
	outcomes := make(chan error, 2)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := f.edits.UpdateTransaction(incomeContext(t), f.owner, f.id, f.input)
			outcomes <- err
		}()
	}
	close(start)
	wg.Wait()
	close(outcomes)
	successes, conflicts := 0, 0
	for err := range outcomes {
		var c *application.TransactionConflictError
		if err == nil {
			successes++
		} else if errors.As(err, &c) {
			conflicts++
			if c.Current.Version != 2 || c.Current.ID != f.id {
				t.Fatalf("conflict=%#v", c)
			}
		} else {
			t.Fatal(err)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("success=%d conflict=%d", successes, conflicts)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
}

func TestTransactionEditRepositoryDetectsMovedAccountAfterLockWait(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	staleInput := f.input
	staleInput.SourceAccountID = "ffffffff-ffff-ffff-ffff-ffffffffffff"
	if _, err := f.migrator.Exec(`INSERT INTO accounts(id,user_id,name,name_normalized,type,opening_balance_minor,tracking_start_date)
 VALUES ($1,$2,'Third','third','cash',0,'2026-09-28')`, staleInput.SourceAccountID, f.owner); err != nil {
		t.Fatal(err)
	}
	blocker, err := f.runtime.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.ExecContext(ctx, `SELECT id FROM accounts WHERE id IN ($1,$2) ORDER BY id FOR UPDATE`, f.incomeFixture.input.DestinationAccountID, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	outcome := make(chan error, 1)
	go func() { _, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, staleInput); outcome <- err }()
	waitForIncomeLock(t, f.migrator, "accounts")
	// Simulate a committed competing edit after this request planned its locks.
	if _, err := blocker.ExecContext(ctx, `UPDATE transactions SET destination_account_id=$2,version=version+1 WHERE id=$1`, f.id, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-outcome:
		var c *application.TransactionConflictError
		if !errors.As(err, &c) || c.Current.Version != 2 || c.Current.DestinationAccountID == nil || *c.Current.DestinationAccountID != f.input.SourceAccountID {
			t.Fatalf("conflict=%v", err)
		}
	case <-ctx.Done():
		t.Fatal("edit did not finish")
	}
}

func TestTransactionEditRepositoryRejectsInvalidReferencesWithoutWrites(t *testing.T) {
	for _, name := range []string{"foreign transaction", "foreign account", "foreign category", "missing transaction", "missing account", "wrong category type", "archived new account", "archived new category", "before tracking", "unsupported type", "old adjustment"} {
		t.Run(name, func(t *testing.T) {
			f := newEditFixture(t)
			owner, id, input := f.owner, f.id, f.input
			switch name {
			case "foreign transaction":
				owner = insertLedgerUser(t, f.migrator, "other_owner")
			case "missing transaction":
				id = "f0000000-0000-0000-0000-000000000001"
			case "missing account":
				input.SourceAccountID = "f0000000-0000-0000-0000-000000000001"
			case "foreign account", "foreign category":
				other := insertLedgerUser(t, f.migrator, "reference_owner")
				repo := ledgerpostgres.NewRepository(f.runtime)
				a, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), other, application.CreateFirstAccountInput{Name: "Foreign", AccountType: "cash", TrackingStartDate: "2026-09-28"})
				if err != nil {
					t.Fatal(err)
				}
				if name == "foreign account" {
					input.SourceAccountID = a.ID
				} else {
					if err := f.migrator.Get(&input.CategoryID, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, other); err != nil {
						t.Fatal(err)
					}
				}
			case "wrong category type":
				input.CategoryID = f.incomeFixture.input.CategoryID
			case "archived new account":
				if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE id=$1`, input.SourceAccountID); err != nil {
					t.Fatal(err)
				}
			case "archived new category":
				if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, input.CategoryID); err != nil {
					t.Fatal(err)
				}
			case "before tracking":
				input.OccurredAt = f.now.Add(-24 * time.Hour)
			case "unsupported type":
				input.Type = "adjustment"
			case "old adjustment":
				if _, err := f.migrator.Exec(`UPDATE transactions SET type='adjustment',category_id=NULL,note='reason' WHERE id=$1`, f.id); err != nil {
					t.Fatal(err)
				}
			}
			before, err := f.edits.ReadTransaction(context.Background(), f.owner, f.id)
			if err != nil {
				t.Fatal(err)
			}
			result, err := f.edits.UpdateTransaction(context.Background(), owner, id, input)
			if err == nil || result.ID != "" {
				t.Fatalf("result=%#v err=%v", result, err)
			}
			if name == "foreign transaction" || name == "missing transaction" {
				if !errors.Is(err, application.ErrTransactionNotFound) {
					t.Fatalf("not found=%v", err)
				}
			} else {
				var v *application.ValidationError
				if !errors.As(err, &v) {
					t.Fatalf("validation=%v", err)
				}
			}
			after, err := f.edits.ReadTransaction(context.Background(), f.owner, f.id)
			if err != nil || !reflect.DeepEqual(before, after) {
				t.Fatalf("before=%#v after=%#v err=%v", before, after, err)
			}
		})
	}
}

func TestTransactionEditRepositoryChecksArchivedAccountBalanceRange(t *testing.T) {
	f := newEditFixture(t)
	// The existing income is valid, but flipping it to an expense would underflow
	// an archived account. Archived balances must be checked just like active ones.
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=$2,archived_at=now() WHERE id=$1`, f.incomeFixture.input.DestinationAccountID, int64(math.MinInt64+100)); err != nil {
		t.Fatal(err)
	}
	f.input.SourceAccountID = f.incomeFixture.input.DestinationAccountID
	_, err := f.edits.UpdateTransaction(context.Background(), f.owner, f.id, f.input)
	var validation *application.ValidationError
	if !errors.As(err, &validation) || len(validation.FieldErrors["amountMinor"]) == 0 {
		t.Fatalf("underflow=%v", err)
	}
	read, err := f.edits.ReadTransaction(context.Background(), f.owner, f.id)
	if err != nil || read.Version != 1 || read.Type != "income" {
		t.Fatalf("read=%#v err=%v", read, err)
	}
}

func newEditFixture(t *testing.T) editFixture {
	t.Helper()
	f := newIncomeFixture(t)
	created, err := f.service.CreateIncome(context.Background(), f.owner, "edit-original-0123456789", f.input)
	if err != nil {
		t.Fatal(err)
	}
	repo := ledgerpostgres.NewRepository(f.runtime)
	a, err := application.NewAccountService(repo, repo).CreateAccount(context.Background(), f.owner, application.CreateAccountInput{Name: "Second", AccountType: "bank", OpeningBalanceMinor: 1000, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	return editFixture{incomeFixture: f, edits: application.NewTransactionEditService(repo, repo, func() time.Time { return f.now }), id: created.ID, input: application.UpdateTransactionInput{Type: "expense", SourceAccountID: a.ID, CategoryID: category, AmountMinor: 150, Note: " แก้ไข ", OccurredAt: f.now, Version: 1}}
}
func TestTransactionEditRepositoryMovesEffectAndReturnsCommittedDetail(t *testing.T) {
	f := newEditFixture(t)
	ctx := context.Background()
	result, err := f.edits.UpdateTransaction(ctx, f.owner, f.id, f.input)
	if err != nil {
		t.Fatal(err)
	}
	if result.ID != f.id || result.Version != 2 || result.Type != "expense" || result.SourceAccountID == nil || *result.SourceAccountID != f.input.SourceAccountID || result.DestinationAccountID != nil || result.Note == nil || *result.Note != "แก้ไข" {
		t.Fatalf("result=%#v", result)
	}
	repo := ledgerpostgres.NewRepository(f.runtime)
	accounts, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range accounts {
		want := int64(-1000)
		if a.ID == f.input.SourceAccountID {
			want = 850
		}
		if a.BalanceMinor != want || !a.HasBeenUsed {
			t.Fatalf("account=%#v want=%d", a, want)
		}
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
	read, err := f.edits.ReadTransaction(ctx, f.owner, f.id)
	if err != nil || read.Version != 2 || read.SourceAccountArchived || read.CategoryArchived {
		t.Fatalf("read=%#v err=%v", read, err)
	}
}
