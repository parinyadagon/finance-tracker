package application

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestServiceContract(t *testing.T) {
	t.Run("prepare default categories", func(t *testing.T) {
		tx := &transactionStub{}
		service := NewService(&unitOfWorkStub{tx: tx}, nil)

		if err := service.PrepareDefaultCategories(context.Background(), "user-1"); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(tx.calls, []string{"lock", "ensure"}) {
			t.Fatalf("transaction calls = %#v", tx.calls)
		}
		if tx.ownerID != "user-1" || len(tx.categories) != 18 {
			t.Fatalf("owner/categories = %q/%d", tx.ownerID, len(tx.categories))
		}
	})

	t.Run("reject invalid authenticated owner", func(t *testing.T) {
		service := NewService(&unitOfWorkStub{tx: &transactionStub{}}, &accountReaderStub{})
		for _, invoke := range []func() error{
			func() error { return service.PrepareDefaultCategories(context.Background(), " ") },
			func() error {
				_, err := service.CreateFirstAccount(context.Background(), "", validFirstAccountInput())
				return err
			},
			func() error {
				_, err := service.ListActiveAccounts(context.Background(), "\t")
				return err
			},
		} {
			var validation *ValidationError
			if err := invoke(); !errors.As(err, &validation) || validation.FieldErrors["userId"][0] != "invalid" {
				t.Fatalf("invalid owner error = %#v", err)
			}
		}
	})

	t.Run("create first account atomically", func(t *testing.T) {
		tx := &transactionStub{inserted: AccountResult{
			ID:                  "account-1",
			Name:                "Café",
			AccountType:         "bank",
			OpeningBalanceMinor: -125075,
			TrackingStartDate:   "2026-09-22",
			Version:             1,
		}}
		service := NewService(&unitOfWorkStub{tx: tx}, nil)

		result, err := service.CreateFirstAccount(context.Background(), "user-1", CreateFirstAccountInput{
			Name:                "  Cafe\u0301  ",
			AccountType:         "bank",
			OpeningBalanceMinor: -125075,
			TrackingStartDate:   "2026-09-22",
		})
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(tx.calls, []string{"lock", "exists", "ensure", "insert"}) {
			t.Fatalf("transaction calls = %#v", tx.calls)
		}
		if tx.account.OwnerID != "user-1" || tx.account.Name.Value() != "Café" ||
			tx.account.Name.ComparisonKey() != "café" || tx.account.AccountType != domain.AccountTypeBank ||
			tx.account.OpeningBalanceMinor != -125075 || tx.account.TrackingStartDate.String() != "2026-09-22" {
			t.Fatalf("account draft = %#v", tx.account)
		}
		if result.BalanceMinor != -125075 || result.OpeningBalanceMinor != -125075 {
			t.Fatalf("result balance = %#v", result)
		}
	})

	t.Run("collect account field validation", func(t *testing.T) {
		service := NewService(&unitOfWorkStub{tx: &transactionStub{}}, nil)
		_, err := service.CreateFirstAccount(context.Background(), "user-1", CreateFirstAccountInput{
			Name:              " ",
			AccountType:       "card",
			TrackingStartDate: "2026-02-30",
		})
		var validation *ValidationError
		if !errors.As(err, &validation) {
			t.Fatalf("validation error = %#v", err)
		}
		want := map[string][]string{
			"name":              {"invalid"},
			"accountType":       {"invalid"},
			"trackingStartDate": {"invalid"},
		}
		if !reflect.DeepEqual(validation.FieldErrors, want) {
			t.Fatalf("field errors = %#v; want %#v", validation.FieldErrors, want)
		}
	})

	t.Run("return stable conflict before writes", func(t *testing.T) {
		tx := &transactionStub{exists: true}
		service := NewService(&unitOfWorkStub{tx: tx}, nil)
		_, err := service.CreateFirstAccount(context.Background(), "user-1", validFirstAccountInput())
		if !errors.Is(err, ErrOnboardingAlreadyCompleted) {
			t.Fatalf("conflict error = %v", err)
		}
		if !reflect.DeepEqual(tx.calls, []string{"lock", "exists"}) {
			t.Fatalf("transaction calls = %#v", tx.calls)
		}
	})

	t.Run("propagate transaction failure", func(t *testing.T) {
		failure := errors.New("transaction failed")
		service := NewService(&unitOfWorkStub{err: failure}, nil)
		if err := service.PrepareDefaultCategories(context.Background(), "user-1"); !errors.Is(err, failure) {
			t.Fatalf("prepare error = %v", err)
		}
	})

	t.Run("list active accounts with derived balance", func(t *testing.T) {
		reader := &accountReaderStub{accounts: []AccountResult{
			{ID: "account-1", Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-09-01", Version: 1},
			{ID: "account-2", Name: "Debt", AccountType: "bank", OpeningBalanceMinor: -5000, BalanceMinor: -5000, TrackingStartDate: "2026-09-02", Version: 1},
		}}
		service := NewService(nil, reader)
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
	service := NewService(&unitOfWorkStub{tx: tx}, nil)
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
	service := NewService(&unitOfWorkStub{tx: tx}, nil)
	_, err := service.CreateAccount(context.Background(), "user-1", validFirstAccountInput())
	if !errors.Is(err, ErrOnboardingRequired) || !reflect.DeepEqual(tx.calls, []string{"lock", "exists"}) {
		t.Fatalf("pre-onboarding create = %v, calls = %#v", err, tx.calls)
	}
}

func TestCreateAdditionalAccountValidatesBeforeWriting(t *testing.T) {
	tx := &transactionStub{exists: true}
	service := NewService(&unitOfWorkStub{tx: tx}, nil)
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

func validFirstAccountInput() CreateFirstAccountInput {
	return CreateFirstAccountInput{
		Name:                "Cash",
		AccountType:         "cash",
		OpeningBalanceMinor: 0,
		TrackingStartDate:   "2026-09-22",
	}
}

type unitOfWorkStub struct {
	tx  *transactionStub
	err error
}

func (s *unitOfWorkStub) WithinTransaction(ctx context.Context, operation func(Transaction) error) error {
	if s.err != nil {
		return s.err
	}
	return operation(s.tx)
}

type transactionStub struct {
	readResult     AccountResult
	calls          []string
	ownerID        domain.UserID
	categories     []CategorySeed
	account        AccountDraft
	exists         bool
	inserted       AccountResult
	lockedAccount  domain.FinancialAccount
	lockAccountErr error
	updatedAccount domain.FinancialAccount
}

func (s *transactionStub) ReadAccount(_ context.Context, _ domain.UserID, _ domain.AccountID) (AccountResult, error) {
	s.calls = append(s.calls, "read account")
	if s.readResult.ID != "" {
		return s.readResult, nil
	}
	account := s.lockedAccount
	if s.updatedAccount.ID() != "" {
		account = s.updatedAccount
	}
	return AccountResult{
		ID: string(account.ID()), Name: account.Name().Value(), AccountType: string(account.Type()),
		OpeningBalanceMinor: int64(account.OpeningBalanceMinor()), BalanceMinor: int64(account.OpeningBalanceMinor()),
		TrackingStartDate: account.TrackingStartDate().String(), Version: int32(account.Version()), HasBeenUsed: account.HasBeenUsed(),
	}, nil
}

func (s *transactionStub) LockOwner(_ context.Context, ownerID domain.UserID) error {
	s.calls = append(s.calls, "lock")
	s.ownerID = ownerID
	return nil
}

func (s *transactionStub) HasAnyAccount(_ context.Context, ownerID domain.UserID) (bool, error) {
	s.calls = append(s.calls, "exists")
	s.ownerID = ownerID
	return s.exists, nil
}

func (s *transactionStub) EnsureCategories(_ context.Context, ownerID domain.UserID, categories []CategorySeed) error {
	s.calls = append(s.calls, "ensure")
	s.ownerID = ownerID
	s.categories = append([]CategorySeed(nil), categories...)
	return nil
}

func (s *transactionStub) InsertAccount(_ context.Context, account AccountDraft) (AccountResult, error) {
	s.calls = append(s.calls, "insert")
	s.account = account
	return s.inserted, nil
}

func (s *transactionStub) LockAccount(_ context.Context, _ domain.UserID, _ domain.AccountID) (domain.FinancialAccount, error) {
	s.calls = append(s.calls, "lock account")
	return s.lockedAccount, s.lockAccountErr
}

func (s *transactionStub) UpdateAccount(_ context.Context, account domain.FinancialAccount) error {
	s.calls = append(s.calls, "update account")
	s.updatedAccount = account
	return nil
}

type accountReaderStub struct {
	ownerID  domain.UserID
	accounts []AccountResult
	err      error
}

func (s *accountReaderStub) ListActiveAccounts(_ context.Context, ownerID domain.UserID) ([]AccountResult, error) {
	s.ownerID = ownerID
	return s.accounts, s.err
}
