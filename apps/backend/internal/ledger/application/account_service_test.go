package application

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

func TestAccountServiceContract(t *testing.T) {
	t.Run("reject invalid authenticated owner", func(t *testing.T) {
		service := NewAccountService(nil, &accountReaderStub{})
		var validation *ValidationError
		if _, err := service.ListActiveAccounts(context.Background(), "\t"); !errors.As(err, &validation) || validation.FieldErrors["userId"][0] != "invalid" {
			t.Fatalf("invalid owner error = %#v", err)
		}
	})

	t.Run("list active accounts with derived balance", func(t *testing.T) {
		reader := &accountReaderStub{accounts: []AccountResult{
			{ID: "account-1", Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-01", Version: 1},
			{ID: "account-2", Name: "Debt", AccountType: "bank", OpeningBalanceMinor: -5000, BalanceMinor: -5000, TrackingStartDate: "2026-09-02", Version: 1},
		}}
		service := NewAccountService(nil, reader)
		accounts, err := service.ListActiveAccounts(context.Background(), "user-1")
		if err != nil {
			t.Fatal(err)
		}
		if reader.ownerID != "user-1" || len(accounts) != 2 || accounts[0].BalanceMinor != 0 || accounts[1].BalanceMinor != -5000 {
			t.Fatalf("accounts = %#v, owner = %q", accounts, reader.ownerID)
		}
	})
}

func TestCreateAdditionalAccount(t *testing.T) {
	tx := &transactionStub{exists: true, inserted: AccountResult{
		ID: "account-2", Name: "Savings", AccountType: "bank",
		OpeningBalanceMinor: -125075, TrackingStartDate: "2026-09-22", Version: 1,
	}}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	result, err := service.CreateAccount(context.Background(), "user-1", CreateAccountInput{
		Name: " Savings ", AccountType: "bank", OpeningBalanceMinor: -125075,
		TrackingStartDate: "2026-09-22",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(tx.calls, []string{"lock", "exists", "insert"}) ||
		tx.account.OwnerID != "user-1" || tx.account.Name.Value() != "Savings" ||
		result.BalanceMinor != -125075 || result.Version != 1 {
		t.Fatalf("additional account = %#v, calls = %#v", result, tx.calls)
	}
}

func TestCreateAdditionalAccountRequiresOnboarding(t *testing.T) {
	tx := &transactionStub{}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	_, err := service.CreateAccount(context.Background(), "user-1", validFirstAccountInput())
	if !errors.Is(err, ErrOnboardingRequired) || !reflect.DeepEqual(tx.calls, []string{"lock", "exists"}) {
		t.Fatalf("pre-onboarding create = %v, calls = %#v", err, tx.calls)
	}
}

func TestCreateAdditionalAccountValidatesBeforeWriting(t *testing.T) {
	tx := &transactionStub{exists: true}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	_, err := service.CreateAccount(context.Background(), "user-1", CreateAccountInput{
		Name: " ", AccountType: "card", TrackingStartDate: "2026-02-30",
	})
	var validation *ValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("validation error = %v", err)
	}
	want := map[string][]string{
		"name": {"invalid"}, "accountType": {"invalid"}, "trackingStartDate": {"invalid"},
	}
	if !reflect.DeepEqual(validation.FieldErrors, want) || len(tx.calls) != 0 {
		t.Fatalf("validation fields/calls = %#v/%#v", validation.FieldErrors, tx.calls)
	}
}
