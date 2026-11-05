package postgres_test

import (
	"context"
	"fmt"
	"reflect"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
)

func TestAccountLifecycleFreshPermanentUsage(t *testing.T) {
	for _, tc := range []struct {
		role        string
		liveBalance int64
		movable     bool
	}{
		{"income", -900, true},
		{"expense", -1100, true},
		{"transfer-source", -1100, true},
		{"transfer-destination", -900, true},
		{"adjustment-positive", -900, false},
		{"adjustment-negative", -1100, false},
	} {
		t.Run(tc.role, func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			accounts := application.NewAccountService(f.repo, f.repo)
			replacement, err := accounts.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Replacement", AccountType: "cash", TrackingStartDate: "2026-09-28"})
			if err != nil {
				t.Fatal(err)
			}
			var category, id string
			source, destination, kind := "", f.input.AccountID, "income"
			switch tc.role {
			case "income":
				category = f.incomeFixture.input.CategoryID
				row, e := f.incomeFixture.service.CreateIncome(ctx, f.owner, "fresh-permanent-income-001", f.incomeFixture.input)
				id, err = row.ID, e
			case "expense":
				if e := f.migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, f.owner); e != nil {
					t.Fatal(e)
				}
				source, destination, kind = f.input.AccountID, "", "expense"
				row, e := application.NewExpenseService(f.repo, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "fresh-permanent-expense-01", application.CreateExpenseInput{SourceAccountID: source, CategoryID: category, AmountMinor: 100, OccurredAt: f.now})
				id, err = row.ID, e
			case "transfer-source", "transfer-destination":
				source, destination, kind = f.input.AccountID, f.other, "transfer"
				if tc.role == "transfer-destination" {
					source, destination = f.other, f.input.AccountID
				}
				row, e := application.NewTransferService(f.repo, func() time.Time { return f.now }).CreateTransfer(ctx, f.owner, "fresh-permanent-transfer-1", application.CreateTransferInput{SourceAccountID: source, DestinationAccountID: destination, AmountMinor: 100, OccurredAt: f.now})
				id, err = row.ID, e
			case "adjustment-positive", "adjustment-negative":
				kind = "adjustment"
				if tc.role == "adjustment-negative" {
					source, destination = f.input.AccountID, ""
				}
				result, e := f.service.Reconcile(ctx, f.owner, "fresh-permanent-adjust-001", application.ReconcileInput{AccountID: f.input.AccountID, ActualBalanceMinor: tc.liveBalance, OccurredAt: f.now, Reason: "count"})
				err = e
				adjustment, ok := result.Adjustment()
				if e == nil && !ok {
					t.Fatal("expected nonzero adjustment")
				}
				id = adjustment.ID
			}
			if err != nil || id == "" {
				t.Fatalf("first use %s %v", tc.role, err)
			}
			var marker time.Time
			if err := f.migrator.Get(&marker, `SELECT first_used_at FROM accounts WHERE id=$1`, f.input.AccountID); err != nil {
				t.Fatal(err)
			}
			claims := freshLifecycleSnapshot(t, f).Claims
			var singleClaim bool
			if err := f.migrator.Get(&singleClaim, `SELECT count(*)=1 AND bool_and(resource_id::text=$2) FROM idempotency_records WHERE user_id=$1`, f.owner, id); err != nil || !singleClaim {
				t.Fatalf("first use must finalize one original claim %v", err)
			}
			stages := []string{"live", "soft-deleted", "purged"}
			if tc.movable {
				stages = []string{"live", "moved", "soft-deleted", "purged"}
			}
			transactionVersion := int32(1)
			for _, stage := range stages {
				if !t.Run(stage, func(t *testing.T) {
					wantBalance := tc.liveBalance
					switch stage {
					case "moved":
						if source == f.input.AccountID {
							source = replacement.ID
						}
						if destination == f.input.AccountID {
							destination = replacement.ID
						}
						row, e := application.NewTransactionEditService(f.repo, f.repo, func() time.Time { return f.now }).UpdateTransaction(ctx, f.owner, id, application.UpdateTransactionInput{Type: kind, SourceAccountID: source, DestinationAccountID: destination, CategoryID: category, AmountMinor: 100, OccurredAt: f.now, Version: transactionVersion})
						if e != nil || row.Version != 2 {
							t.Fatalf("move %#v %v", row, e)
						}
						transactionVersion++
						wantBalance = -1000
					case "soft-deleted":
						var clock time.Time
						if e := f.migrator.Get(&clock, `SELECT clock_timestamp()`); e != nil {
							t.Fatal(e)
						}
						deletedAt := clock.Add(-11 * time.Second)
						t.Log("controlled DatabaseNow seeds the original Delete eleven seconds before the current database clock so production cleanup can purge without an elapsed-time wait")
						deleted, e := application.NewTransactionLifecycleService(freshLifecycleDeleteClock{f.repo, deletedAt}, reconciliationTestTokens{}).DeleteTransaction(ctx, f.owner, id, transactionVersion)
						if e != nil || deleted.UndoToken == "" {
							t.Fatalf("controlled expired Delete %v", e)
						}
						transactionVersion++
						var actual time.Time
						if e := f.migrator.Get(&actual, `SELECT deleted_at FROM transactions WHERE id=$1`, id); e != nil || !actual.Equal(deletedAt) {
							t.Fatalf("controlled Delete clock %v", e)
						}
						wantBalance = -1000
					case "purged":
						count, e := f.repo.CleanupExpiredTransactions(ctx, 10)
						if e != nil || count != 1 {
							t.Fatalf("expired fixture purge %d %v", count, e)
						}
						wantBalance = -1000
					}
					var exact bool
					if stage == "purged" {
						if e := f.migrator.Get(&exact, `SELECT count(*)=0 FROM transactions WHERE user_id=$1`, f.owner); e != nil || !exact {
							t.Fatalf("purge retained a ledger row %v", e)
						}
					} else if e := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(id::text=$2 AND type=$3 AND amount_minor=100 AND COALESCE(source_account_id::text,'')=$4 AND COALESCE(destination_account_id::text,'')=$5 AND COALESCE(category_id::text,'')=$6 AND version=$7 AND (deleted_at IS NOT NULL)=$8) FROM transactions WHERE user_id=$1`, f.owner, id, kind, source, destination, category, transactionVersion, stage == "soft-deleted"); e != nil || !exact {
						t.Fatalf("literal provenance/stage row %v", e)
					}
					a := f.account(t, f.input.AccountID)
					if a.BalanceMinor != wantBalance || !a.HasBeenUsed {
						t.Fatalf("permanent use/balance %#v want %d", a, wantBalance)
					}
					before := freshLifecycleSnapshot(t, f)
					if before.Claims != claims {
						t.Fatal("history lifecycle changed original idempotency claim")
					}
					input := application.UpdateAccountInput{Version: a.Version, CreateAccountInput: application.CreateAccountInput{Name: a.Name, AccountType: a.AccountType, OpeningBalanceMinor: -999, TrackingStartDate: "2026-09-28"}}
					_, e := accounts.UpdateAccount(ctx, f.owner, a.ID, input)
					assertLifecycleField(t, e, "openingBalanceMinor", "locked")
					if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
						t.Fatal("opening guard wrote owned rows")
					}
					input.OpeningBalanceMinor, input.TrackingStartDate = -1000, "2026-09-29"
					_, e = accounts.UpdateAccount(ctx, f.owner, a.ID, input)
					assertLifecycleField(t, e, "trackingStartDate", "locked")
					if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
						t.Fatal("tracking guard wrote owned rows")
					}
					assertLifecycleField(t, f.lifecycle.DeleteAccount(ctx, f.owner, a.ID, a.Version), "accountId", "used")
					if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
						t.Fatal("Delete guard wrote owned rows")
					}
					archived, e := f.lifecycle.ArchiveAccount(ctx, f.owner, a.ID, a.Version, wantBalance)
					if e != nil {
						t.Fatal(e)
					}
					renamed, e := f.lifecycle.EditArchivedMetadata(ctx, f.owner, a.ID, archived.Account.Version, "Used "+stage, "bank")
					if e != nil || !renamed.Account.HasBeenUsed || renamed.Account.Name != "Used "+stage {
						t.Fatalf("archived metadata %#v %v", renamed, e)
					}
					unarchived, e := f.lifecycle.UnarchiveAccount(ctx, f.owner, a.ID, renamed.Account.Version)
					if e != nil || unarchived.Account.Archived || !unarchived.Account.HasBeenUsed || unarchived.Account.Version != a.Version+3 || unarchived.Account.BalanceMinor != wantBalance {
						t.Fatalf("permanent-use round trip %#v %v", unarchived, e)
					}
					var preserved bool
					if e := f.migrator.Get(&preserved, `SELECT first_used_at=$2 AND opening_balance_minor=-1000 AND tracking_start_date='2026-09-28'::date FROM accounts WHERE id=$1`, a.ID, marker); e != nil || !preserved {
						t.Fatalf("immutable usage fields %v", e)
					}
					after := freshLifecycleSnapshot(t, f)
					if before.Transactions != after.Transactions || before.Categories != after.Categories || before.Claims != after.Claims || before.Accounts[f.other] != after.Accounts[f.other] || before.Accounts[replacement.ID] != after.Accounts[replacement.ID] {
						t.Fatal("account lifecycle changed other owned rows")
					}
				}) {
					return
				}
			}
		})
	}
}

type freshLifecycleDeleteClock struct {
	application.TransactionLifecycleUnitOfWork
	at time.Time
}
type freshLifecycleDeleteClockTx struct {
	application.TransactionLifecycleTransaction
	at time.Time
}

func (u freshLifecycleDeleteClock) WithinTransactionLifecycle(ctx context.Context, fn func(application.TransactionLifecycleTransaction) error) error {
	return u.TransactionLifecycleUnitOfWork.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
		return fn(freshLifecycleDeleteClockTx{tx, u.at})
	})
}
func (tx freshLifecycleDeleteClockTx) DatabaseNow(ctx context.Context) (time.Time, error) {
	if _, err := tx.TransactionLifecycleTransaction.DatabaseNow(ctx); err != nil {
		return time.Time{}, err
	}
	return tx.at, nil
}

func TestAccountLifecycleFreshVirginAndNoOpControls(t *testing.T) {
	for _, noop := range []bool{false, true} {
		t.Run(fmt.Sprintf("noop=%t", noop), func(t *testing.T) {
			f := newAccountLifecycleFixture(t)
			ctx := incomeContext(t)
			before := freshLifecycleSnapshot(t, f)
			if noop {
				result, err := f.service.Reconcile(ctx, f.owner, "fresh-noop-control-00001", application.ReconcileInput{AccountID: f.input.AccountID, ActualBalanceMinor: -1000, OccurredAt: f.now, Reason: "count"})
				if _, ok := result.Adjustment(); err != nil || ok {
					t.Fatalf("no-op %v", err)
				}
				after := freshLifecycleSnapshot(t, f)
				if !reflect.DeepEqual(before.Accounts, after.Accounts) || before.Categories != after.Categories || after.Transactions != "[]" {
					t.Fatal("no-op changed financial rows")
				}
				var claims int
				if err := f.migrator.Get(&claims, `SELECT count(*) FROM idempotency_records WHERE user_id=$1 AND operation='reconcile_account' AND idempotency_key='fresh-noop-control-00001' AND resource_id IS NULL`, f.owner); err != nil || claims != 1 {
					t.Fatalf("no-op final claim %d %v", claims, err)
				}
			}
			archived, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000)
			if err != nil {
				t.Fatal(err)
			}
			unarchived, err := f.lifecycle.UnarchiveAccount(ctx, f.owner, f.input.AccountID, archived.Account.Version)
			if err != nil || unarchived.Account.HasBeenUsed {
				t.Fatalf("virgin lifecycle %#v %v", unarchived, err)
			}
			updated, err := application.NewAccountService(f.repo, f.repo).UpdateAccount(ctx, f.owner, f.input.AccountID, application.UpdateAccountInput{Version: 3, CreateAccountInput: application.CreateAccountInput{Name: "Virgin edited", AccountType: "bank", OpeningBalanceMinor: -1100, TrackingStartDate: "2026-09-29"}})
			if err != nil || updated.HasBeenUsed || updated.Version != 4 || updated.OpeningBalanceMinor != -1100 || updated.TrackingStartDate != "2026-09-29" {
				t.Fatalf("virgin opening/date positive control %#v %v", updated, err)
			}
			beforeDelete := freshLifecycleSnapshot(t, f)
			if err := f.lifecycle.DeleteAccount(ctx, f.owner, f.input.AccountID, 4); err != nil {
				t.Fatal("virgin Delete positive control", err)
			}
			delete(beforeDelete.Accounts, f.input.AccountID)
			if !reflect.DeepEqual(beforeDelete, freshLifecycleSnapshot(t, f)) {
				t.Fatal("virgin Delete changed other owned rows")
			}
		})
	}
}
