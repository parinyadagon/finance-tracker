package application

import (
	"context"
	"reflect"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestUpdateAccountUsesLockedStateAndIncrementsVersion(t *testing.T) {
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, time.September, 21)
	account, _ := domain.NewFinancialAccount("account-1", "owner-1", name, domain.AccountTypeCash, 0, date)
	tx := &transactionStub{lockedAccount: account}
	service := NewService(&unitOfWorkStub{tx: tx}, nil)
	updated, err := service.UpdateAccount(context.Background(), "owner-1", "account-1", UpdateAccountInput{
		CreateAccountInput: CreateAccountInput{Name: " Savings ", AccountType: "bank", OpeningBalanceMinor: -125075,
			TrackingStartDate: "2026-09-22"},
		Version: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(tx.calls, []string{"lock account", "update account"}) ||
		tx.updatedAccount.OwnerID() != "owner-1" || tx.updatedAccount.Name().Value() != "Savings" ||
		updated.Version != 2 || updated.OpeningBalanceMinor != -125075 || updated.BalanceMinor != -125075 {
		t.Fatalf("updated = %#v, calls = %#v, saved = %#v", updated, tx.calls, tx.updatedAccount)
	}
}

func TestUpdateAccountRejectsStaleVersion(t *testing.T) { t.Skip("next TDG cycle") }
func TestUpdateAccountRejectsCrossOwner(t *testing.T)   { t.Skip("next TDG cycle") }
