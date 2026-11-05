package postgres_test

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
)

func TestAccountLifecycleFreshDeleteWinsAgainstArchive(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	before := freshLifecycleSnapshot(t, f)
	firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "fresh_delete_first")
	secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "fresh_archive_waiter")
	hold := &heldAccountLifecycle{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
	defer func() {
		select {
		case <-hold.release:
		default:
			close(hold.release)
		}
	}()
	first, second := make(chan error, 1), make(chan error, 1)
	go func() {
		first <- application.NewAccountLifecycleService(hold).DeleteAccount(ctx, f.owner, f.input.AccountID, 1)
	}()
	awaitLifecycleReached(t, ctx, hold.reached, first)
	go func() {
		_, err := application.NewAccountLifecycleService(secondRepo).ArchiveAccount(ctx, f.owner, f.other, 1, 200)
		second <- err
	}()
	awaitLifecycleBlock(t, f.migrator, firstName, secondName)
	close(hold.release)
	if err := receiveLifecycleError(t, ctx, first); err != nil {
		t.Fatal(err)
	}
	assertLifecycleField(t, receiveLifecycleError(t, ctx, second), "accountId", "last_active")
	delete(before.Accounts, f.input.AccountID)
	if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
		t.Fatal("losing Archive changed the remaining account or other owned rows")
	}
	if a := f.account(t, f.other); a.Archived || a.Version != 1 || a.BalanceMinor != 200 {
		t.Fatalf("last active account %#v", a)
	}
}

type freshHeldAccountCreate struct {
	*ledgerpostgres.Repository
	reached, release chan struct{}
}

func (h *freshHeldAccountCreate) WithinTransaction(ctx context.Context, fn func(application.AccountTransaction) error) error {
	return h.Repository.WithinTransaction(ctx, func(tx application.AccountTransaction) error {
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

func TestAccountLifecycleFreshCreateWinsAgainstUnarchiveName(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000); err != nil {
		t.Fatal(err)
	}
	before := freshLifecycleSnapshot(t, f)
	firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "fresh_create_first")
	secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "fresh_unarchive_waiter")
	hold := &freshHeldAccountCreate{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
	defer func() {
		select {
		case <-hold.release:
		default:
			close(hold.release)
		}
	}()
	first, second := make(chan error, 1), make(chan error, 1)
	var created application.AccountResult
	go func() {
		var err error
		created, err = application.NewAccountService(hold, firstRepo).CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: " CASH ", AccountType: "cash", TrackingStartDate: "2026-09-28"})
		first <- err
	}()
	awaitLifecycleReached(t, ctx, hold.reached, first)
	go func() {
		_, err := application.NewAccountLifecycleService(secondRepo).UnarchiveAccount(ctx, f.owner, f.input.AccountID, 2)
		second <- err
	}()
	awaitLifecycleBlock(t, f.migrator, firstName, secondName)
	close(hold.release)
	if err := receiveLifecycleError(t, ctx, first); err != nil {
		t.Fatal(err)
	}
	if err := receiveLifecycleError(t, ctx, second); !errors.Is(err, application.ErrAccountNameConflict) {
		t.Fatalf("name collision %v", err)
	}
	after := freshLifecycleSnapshot(t, f)
	if created.ID == "" || created.Name != "CASH" || created.Version != 1 || created.OpeningBalanceMinor != 0 || created.HasBeenUsed {
		t.Fatalf("created account %#v", created)
	}
	if _, exists := after.Accounts[created.ID]; !exists {
		t.Fatal("winning Create account missing")
	}
	delete(after.Accounts, created.ID)
	if !reflect.DeepEqual(before, after) {
		t.Fatal("losing Unarchive changed archived target or other owned rows")
	}
}

func TestAccountLifecycleFreshTransferDestinationBothOrders(t *testing.T) {
	for _, winner := range []string{"transfer", "archive"} {
		t.Run(winner, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			before := freshLifecycleSnapshot(t, f)
			firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "fresh_destination_first")
			secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "fresh_destination_waiter")
			first, second := make(chan error, 1), make(chan error, 1)
			input := application.CreateTransferInput{SourceAccountID: f.other, DestinationAccountID: f.input.AccountID, AmountMinor: 100, OccurredAt: f.now}
			if winner == "transfer" {
				hold := &heldReconciliationWriter{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
				defer hold.unblock()
				go func() {
					_, err := application.NewTransferService(hold, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "fresh-destination-00001", input)
					first <- err
				}()
				awaitLifecycleReached(t, ctx, hold.reached, first)
				go func() {
					_, err := application.NewAccountLifecycleService(secondRepo).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
					second <- err
				}()
				awaitLifecycleBlock(t, f.migrator, firstName, secondName)
				hold.unblock()
				if err := receiveLifecycleError(t, ctx, first); err != nil {
					t.Fatal(err)
				}
				var conflict *application.ManagedAccountConflictError
				if err := receiveLifecycleError(t, ctx, second); !errors.As(err, &conflict) || conflict.Reason != "balance_changed" || conflict.Current.Account.Version != 1 || conflict.Current.Account.BalanceMinor != -900 || conflict.Current.Account.Archived {
					t.Fatalf("fresh destination balance conflict %#v %v", conflict, err)
				}
				if a := f.account(t, f.input.AccountID); a.Version != 1 || a.Archived || !a.HasBeenUsed || a.BalanceMinor != -900 {
					t.Fatalf("destination account %#v", a)
				}
				if a := f.account(t, f.other); a.Version != 1 || !a.HasBeenUsed || a.BalanceMinor != 100 {
					t.Fatalf("source account %#v", a)
				}
				var exact bool
				if err := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(type='transfer' AND amount_minor=100 AND source_account_id=$2 AND destination_account_id=$3 AND category_id IS NULL AND version=1 AND deleted_at IS NULL) FROM transactions WHERE user_id=$1`, f.owner, f.other, f.input.AccountID); err != nil || !exact {
					t.Fatalf("literal transfer row %v", err)
				}
				if err := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(operation='create_transfer' AND idempotency_key='fresh-destination-00001' AND resource_id IN (SELECT id FROM transactions WHERE user_id=$1)) FROM idempotency_records WHERE user_id=$1`, f.owner); err != nil || !exact {
					t.Fatalf("transfer claim %v", err)
				}
				if err := f.migrator.Get(&exact, `SELECT count(*)=2 AND bool_and((to_jsonb(a)-'first_used_at')=CASE WHEN id=$2 THEN $3::jsonb-'first_used_at' ELSE $4::jsonb-'first_used_at' END) FROM accounts a WHERE user_id=$1`, f.owner, f.input.AccountID, before.Accounts[f.input.AccountID], before.Accounts[f.other]); err != nil || !exact {
					t.Fatalf("losing Archive changed account columns %v", err)
				}
				if before.Categories != freshLifecycleSnapshot(t, f).Categories {
					t.Fatal("transfer touched categories")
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
					_, err := application.NewAccountLifecycleService(hold).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
					first <- err
				}()
				awaitLifecycleReached(t, ctx, hold.reached, first)
				go func() {
					_, err := application.NewTransferService(secondRepo, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "fresh-destination-00001", input)
					second <- err
				}()
				awaitLifecycleBlock(t, f.migrator, firstName, secondName)
				close(hold.release)
				if err := receiveLifecycleError(t, ctx, first); err != nil {
					t.Fatal(err)
				}
				assertLifecycleField(t, receiveLifecycleError(t, ctx, second), "destinationAccountId", "invalid")
				after := freshLifecycleSnapshot(t, f)
				if before.Accounts[f.other] != after.Accounts[f.other] || before.Categories != after.Categories || after.Transactions != "[]" || after.Claims != "[]" {
					t.Fatal("failed destination transfer left partial rows or markers")
				}
				if a := f.account(t, f.input.AccountID); a.Version != 2 || !a.Archived || a.HasBeenUsed || a.BalanceMinor != -1000 {
					t.Fatalf("archive-first destination %#v", a)
				}
				var preserved bool
				if err := f.migrator.Get(&preserved, `SELECT (to_jsonb(a)-ARRAY['version','updated_at','archived_at'])=($2::jsonb-ARRAY['version','updated_at','archived_at']) FROM accounts a WHERE id=$1`, f.input.AccountID, before.Accounts[f.input.AccountID]); err != nil || !preserved {
					t.Fatalf("failed Transfer changed archived target columns %v", err)
				}
			}
		})
	}
}

func TestAccountLifecycleFreshArchiveBeforeHistoricalMove(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	income, err := f.incomeFixture.service.CreateIncome(ctx, f.owner, "fresh-history-move-00001", f.incomeFixture.input)
	if err != nil {
		t.Fatal(err)
	}
	before := freshLifecycleSnapshot(t, f)
	var marker time.Time
	if err := f.migrator.Get(&marker, `SELECT first_used_at FROM accounts WHERE id=$1`, f.input.AccountID); err != nil {
		t.Fatal(err)
	}
	firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "fresh_history_archive")
	secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "fresh_history_move")
	hold := &heldAccountLifecycle{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
	defer func() {
		select {
		case <-hold.release:
		default:
			close(hold.release)
		}
	}()
	first, second := make(chan error, 1), make(chan error, 1)
	go func() {
		_, err := application.NewAccountLifecycleService(hold).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -900)
		first <- err
	}()
	awaitLifecycleReached(t, ctx, hold.reached, first)
	go func() {
		_, err := application.NewTransactionEditService(secondRepo, f.repo, func() time.Time { return f.now }).UpdateTransaction(ctx, f.owner, income.ID, application.UpdateTransactionInput{Type: "income", DestinationAccountID: f.other, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 100, OccurredAt: f.now, Version: 1})
		second <- err
	}()
	awaitLifecycleBlock(t, f.migrator, firstName, secondName)
	close(hold.release)
	if err := receiveLifecycleError(t, ctx, first); err != nil {
		t.Fatal(err)
	}
	if err := receiveLifecycleError(t, ctx, second); err != nil {
		t.Fatal("historical move to active account", err)
	}
	if a := f.account(t, f.input.AccountID); !a.Archived || !a.HasBeenUsed || a.Version != 2 || a.BalanceMinor != -1000 {
		t.Fatalf("archived former reference %#v", a)
	}
	if a := f.account(t, f.other); a.Archived || !a.HasBeenUsed || a.Version != 1 || a.BalanceMinor != 300 {
		t.Fatalf("new active reference %#v", a)
	}
	var exact bool
	if err := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(id=$2 AND type='income' AND amount_minor=100 AND source_account_id IS NULL AND destination_account_id=$3 AND category_id=$4 AND version=2 AND deleted_at IS NULL) FROM transactions WHERE user_id=$1`, f.owner, income.ID, f.other, f.incomeFixture.input.CategoryID); err != nil || !exact {
		t.Fatalf("historical move row %v", err)
	}
	if err := f.migrator.Get(&exact, `SELECT first_used_at=$2 FROM accounts WHERE id=$1`, f.input.AccountID, marker); err != nil || !exact {
		t.Fatalf("former reference lost first use %v", err)
	}
	after := freshLifecycleSnapshot(t, f)
	if before.Claims != after.Claims || before.Categories != after.Categories {
		t.Fatal("historical move changed claim or category")
	}
}

func TestAccountLifecycleFreshNoOpReconciliationBothOrders(t *testing.T) {
	for _, winner := range []string{"reconcile", "archive"} {
		t.Run(winner, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			before := freshLifecycleSnapshot(t, f)
			input := application.ReconcileInput{AccountID: f.input.AccountID, ActualBalanceMinor: -1000, OccurredAt: f.now, Reason: "count"}
			firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "fresh_noop_first")
			secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "fresh_noop_waiter")
			first, second := make(chan error, 1), make(chan error, 1)
			if winner == "reconcile" {
				hold := &heldReconciliationWriter{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}
				defer hold.unblock()
				go func() {
					result, err := application.NewReconciliationService(hold).Reconcile(ctx, f.owner, "fresh-noop-race-00001", input)
					if _, ok := result.Adjustment(); err == nil && ok {
						err = errors.New("no-op created adjustment")
					}
					first <- err
				}()
				awaitLifecycleReached(t, ctx, hold.reached, first)
				go func() {
					_, err := application.NewAccountLifecycleService(secondRepo).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
					second <- err
				}()
				awaitLifecycleBlock(t, f.migrator, firstName, secondName)
				hold.unblock()
				if err := receiveLifecycleError(t, ctx, first); err != nil {
					t.Fatal(err)
				}
				if err := receiveLifecycleError(t, ctx, second); err != nil {
					t.Fatal(err)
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
					_, err := application.NewAccountLifecycleService(hold).ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
					first <- err
				}()
				awaitLifecycleReached(t, ctx, hold.reached, first)
				go func() {
					_, err := application.NewReconciliationService(secondRepo).Reconcile(ctx, f.owner, "fresh-noop-race-00001", input)
					second <- err
				}()
				awaitLifecycleBlock(t, f.migrator, firstName, secondName)
				close(hold.release)
				if err := receiveLifecycleError(t, ctx, first); err != nil {
					t.Fatal(err)
				}
				assertLifecycleField(t, receiveLifecycleError(t, ctx, second), "accountId", "invalid")
			}
			if a := f.account(t, f.input.AccountID); !a.Archived || a.HasBeenUsed || a.Version != 2 || a.BalanceMinor != -1000 {
				t.Fatalf("no-op lifecycle result %#v", a)
			}
			after := freshLifecycleSnapshot(t, f)
			if before.Accounts[f.other] != after.Accounts[f.other] || before.Categories != after.Categories || after.Transactions != "[]" {
				t.Fatal("no-op race changed unrelated financial rows")
			}
			var preserved bool
			if err := f.migrator.Get(&preserved, `SELECT (to_jsonb(a)-ARRAY['version','updated_at','archived_at'])=($2::jsonb-ARRAY['version','updated_at','archived_at']) FROM accounts a WHERE id=$1`, f.input.AccountID, before.Accounts[f.input.AccountID]); err != nil || !preserved {
				t.Fatalf("no-op race changed target columns beyond Archive %v", err)
			}
			var claims int
			if err := f.migrator.Get(&claims, `SELECT count(*) FROM idempotency_records WHERE user_id=$1`, f.owner); err != nil {
				t.Fatal(err)
			}
			if winner == "reconcile" {
				var finalized bool
				if err := f.migrator.Get(&finalized, `SELECT operation='reconcile_account' AND idempotency_key='fresh-noop-race-00001' AND resource_id IS NULL FROM idempotency_records WHERE user_id=$1`, f.owner); err != nil || !finalized || claims != 1 {
					t.Fatalf("no-op claim count=%d %v", claims, err)
				}
				result, err := f.service.Reconcile(ctx, f.owner, "fresh-noop-race-00001", input)
				if _, ok := result.Adjustment(); err != nil || ok {
					t.Fatalf("archived no-op replay %v", err)
				}
				if !reflect.DeepEqual(after, freshLifecycleSnapshot(t, f)) {
					t.Fatal("no-op replay changed rows")
				}
			} else if claims != 0 {
				t.Fatal("rejected no-op left partial claim")
			}
		})
	}
}

type freshFirstUseStore interface {
	application.ExpenseUnitOfWork
	application.TransferUnitOfWork
	application.ReconciliationUnitOfWork
}

func TestAccountLifecycleFreshFirstUseDeleteAdditionalProvenance(t *testing.T) {
	for _, tc := range []struct {
		role                  string
		balance, otherBalance int64
		field                 string
	}{
		{"expense", -1100, 200, ""},
		{"transfer-source", -1100, 300, "sourceAccountId"},
		{"transfer-destination", -900, 100, "destinationAccountId"},
		{"adjustment-positive", -900, 200, "accountId"},
		{"adjustment-negative", -1100, 200, "accountId"},
	} {
		for _, winner := range []string{"ledger", "delete"} {
			t.Run(tc.role+"/"+winner, func(t *testing.T) {
				f := newAccountLifecycleFixture(t)
				ctx := incomeContext(t)
				before := freshLifecycleSnapshot(t, f)
				var category string
				if tc.role == "expense" {
					if err := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, f.owner); err != nil {
						t.Fatal(err)
					}
				}
				var categoryMetadata string
				if err := f.migrator.Get(&categoryMetadata, `SELECT COALESCE(jsonb_agg(CASE WHEN id::text=$2 THEN to_jsonb(c)-'first_used_at' ELSE to_jsonb(c) END ORDER BY id),'[]'::jsonb)::text FROM categories c WHERE user_id=$1`, f.owner, category); err != nil {
					t.Fatal(err)
				}
				create := func(store freshFirstUseStore) (string, error) {
					switch tc.role {
					case "expense":
						row, err := application.NewExpenseService(store, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "fresh-first-use-00001", application.CreateExpenseInput{SourceAccountID: f.input.AccountID, CategoryID: category, AmountMinor: 100, OccurredAt: f.now})
						return row.ID, err
					case "transfer-source", "transfer-destination":
						source, destination := f.input.AccountID, f.other
						if tc.role == "transfer-destination" {
							source, destination = f.other, f.input.AccountID
						}
						row, err := application.NewTransferService(store, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "fresh-first-use-00001", application.CreateTransferInput{SourceAccountID: source, DestinationAccountID: destination, AmountMinor: 100, OccurredAt: f.now})
						return row.ID, err
					default:
						result, err := application.NewReconciliationService(store).Reconcile(ctx, f.owner, "fresh-first-use-00001", application.ReconcileInput{AccountID: f.input.AccountID, ActualBalanceMinor: tc.balance, OccurredAt: f.now, Reason: "count"})
						adjustment, ok := result.Adjustment()
						if err == nil && !ok {
							return "", errors.New("nonzero reconciliation created no adjustment")
						}
						return adjustment.ID, err
					}
				}
				firstRepo, firstName := reconciliationActor(t, f.reconciliationFixture, "fresh_usage_first")
				secondRepo, secondName := reconciliationActor(t, f.reconciliationFixture, "fresh_usage_waiter")
				first, second := make(chan error, 1), make(chan error, 1)
				var id string
				if winner == "ledger" {
					hold := &heldAccountLedgerWriter{&heldReconciliationWriter{Repository: firstRepo, reached: make(chan struct{}), release: make(chan struct{})}}
					defer hold.unblock()
					go func() { var err error; id, err = create(hold); first <- err }()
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
					if a := f.account(t, f.input.AccountID); !a.HasBeenUsed || a.Archived || a.Version != 1 || a.BalanceMinor != tc.balance {
						t.Fatalf("first-use target %#v", a)
					}
					if a := f.account(t, f.other); a.Archived || a.Version != 1 || a.BalanceMinor != tc.otherBalance {
						t.Fatalf("counterparty %#v", a)
					}
					kind, source, destination, operation := "adjustment", "", f.input.AccountID, "reconcile_account"
					if tc.role == "expense" {
						kind, source, destination, operation = "expense", f.input.AccountID, "", "create_expense"
					}
					if tc.role == "transfer-source" {
						kind, source, destination, operation = "transfer", f.input.AccountID, f.other, "create_transfer"
					}
					if tc.role == "transfer-destination" {
						kind, source, destination, operation = "transfer", f.other, f.input.AccountID, "create_transfer"
					}
					if tc.role == "adjustment-negative" {
						source, destination = f.input.AccountID, ""
					}
					var exact bool
					if err := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(id::text=$2 AND type=$3 AND amount_minor=100 AND COALESCE(source_account_id::text,'')=$4 AND COALESCE(destination_account_id::text,'')=$5 AND COALESCE(category_id::text,'')=$6 AND version=1 AND deleted_at IS NULL) FROM transactions WHERE user_id=$1`, f.owner, id, kind, source, destination, category); err != nil || !exact {
						t.Fatalf("literal first-use ledger row %v", err)
					}
					if err := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(operation=$2 AND idempotency_key='fresh-first-use-00001' AND resource_id::text=$3) FROM idempotency_records WHERE user_id=$1`, f.owner, operation, id); err != nil || !exact {
						t.Fatalf("single finalized claim %v", err)
					}
					if err := f.migrator.Get(&exact, `SELECT count(*)=2 AND bool_and((to_jsonb(a)-'first_used_at')=CASE WHEN id=$2 THEN $3::jsonb-'first_used_at' ELSE $4::jsonb-'first_used_at' END) FROM accounts a WHERE user_id=$1`, f.owner, f.input.AccountID, before.Accounts[f.input.AccountID], before.Accounts[f.other]); err != nil || !exact {
						t.Fatalf("losing Delete changed account columns %v", err)
					}
					var categoryAfter string
					if err := f.migrator.Get(&categoryAfter, `SELECT COALESCE(jsonb_agg(CASE WHEN id::text=$2 THEN to_jsonb(c)-'first_used_at' ELSE to_jsonb(c) END ORDER BY id),'[]'::jsonb)::text FROM categories c WHERE user_id=$1`, f.owner, category); err != nil || categoryAfter != categoryMetadata {
						t.Fatalf("first use changed category fields beyond its usage marker %v", err)
					}
					if tc.role == "expense" {
						if err := f.migrator.Get(&exact, `SELECT first_used_at IS NOT NULL FROM categories WHERE id=$1`, category); err != nil || !exact {
							t.Fatalf("expense category usage marker %v", err)
						}
					}
					if tc.role == "transfer-source" || tc.role == "transfer-destination" {
						if !f.account(t, f.other).HasBeenUsed {
							t.Fatal("transfer counterparty lost first use")
						}
					} else if before.Accounts[f.other] != freshLifecycleSnapshot(t, f).Accounts[f.other] {
						t.Fatal("first use or losing Delete changed unrelated account")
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
					go func() { _, err := create(secondRepo); second <- err }()
					awaitLifecycleBlock(t, f.migrator, firstName, secondName)
					close(hold.release)
					if err := receiveLifecycleError(t, ctx, first); err != nil {
						t.Fatal(err)
					}
					err := receiveLifecycleError(t, ctx, second)
					if tc.role == "expense" {
						if !errors.Is(err, application.ErrAccountNotFound) {
							t.Fatalf("deleted expense target %v", err)
						}
					} else {
						assertLifecycleField(t, err, tc.field, "invalid")
					}
					delete(before.Accounts, f.input.AccountID)
					if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
						t.Fatal("failed first use left a transaction, orphan claim, marker or other partial write")
					}
				}
			})
		}
	}
}
