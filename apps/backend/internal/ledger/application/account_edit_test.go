package application

import (
	"context"
	"errors"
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
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	updated, err := service.UpdateAccount(context.Background(), "owner-1", "account-1", UpdateAccountInput{
		CreateAccountInput: CreateAccountInput{Name: " Savings ", AccountType: "bank", OpeningBalanceMinor: -125075,
			TrackingStartDate: "2026-09-22"},
		Version: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(tx.calls, []string{"lock account", "update account", "read account"}) ||
		tx.updatedAccount.OwnerID() != "owner-1" || tx.updatedAccount.Name().Value() != "Savings" ||
		updated.Version != 2 || updated.OpeningBalanceMinor != -125075 || updated.BalanceMinor != -125075 {
		t.Fatalf("updated = %#v, calls = %#v, saved = %#v", updated, tx.calls, tx.updatedAccount)
	}
}

func TestUpdateAccountRejectsStaleVersion(t *testing.T) {
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, time.September, 21)
	account, _ := domain.ReconstituteFinancialAccount("account-1", "owner-1", name, domain.AccountTypeCash, 100, date, nil, nil, 2)
	tx := &transactionStub{lockedAccount: account}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	_, err := service.UpdateAccount(context.Background(), "owner-1", "account-1", UpdateAccountInput{
		CreateAccountInput: validFirstAccountInput(), Version: 1,
	})
	var conflict *AccountConflictError
	if !errors.As(err, &conflict) || conflict.Current.ID != "account-1" ||
		conflict.Current.Version != 2 || conflict.Current.BalanceMinor != 100 ||
		!reflect.DeepEqual(tx.calls, []string{"lock account", "read account"}) {
		t.Fatalf("stale edit = %v, calls = %#v", err, tx.calls)
	}
}

func TestUpdateAccountRejectsCrossOwner(t *testing.T) {
	tx := &transactionStub{lockAccountErr: ErrAccountNotFound}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	_, err := service.UpdateAccount(context.Background(), "owner-2", "account-1", UpdateAccountInput{
		CreateAccountInput: validFirstAccountInput(), Version: 1,
	})
	if !errors.Is(err, ErrAccountNotFound) || !reflect.DeepEqual(tx.calls, []string{"lock account"}) {
		t.Fatalf("cross-owner edit = %v, calls = %#v", err, tx.calls)
	}
}

func TestUpdateAccountRejectsInvalidFieldsBeforeWrites(t *testing.T) {
	tx := &transactionStub{}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	for _, input := range []UpdateAccountInput{
		{CreateAccountInput: CreateAccountInput{Name: " ", AccountType: "card", TrackingStartDate: "2026-02-30"}, Version: 1},
		{CreateAccountInput: validFirstAccountInput(), Version: 0},
	} {
		_, err := service.UpdateAccount(context.Background(), "owner-1", "account-1", input)
		var validation *ValidationError
		if !errors.As(err, &validation) || len(tx.calls) != 0 {
			t.Fatalf("invalid edit = %v, calls = %#v", err, tx.calls)
		}
	}
}
