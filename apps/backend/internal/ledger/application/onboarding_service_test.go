package application

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestOnboardingServiceContract(t *testing.T) {
	t.Run("prepare default categories", func(t *testing.T) {
		tx := &transactionStub{}
		service := NewOnboardingService(&unitOfWorkStub{tx: tx})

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
		service := NewOnboardingService(&unitOfWorkStub{tx: &transactionStub{}})
		for _, invoke := range []func() error{
			func() error { return service.PrepareDefaultCategories(context.Background(), " ") },
			func() error {
				_, err := service.CreateFirstAccount(context.Background(), "", validFirstAccountInput())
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
		service := NewOnboardingService(&unitOfWorkStub{tx: tx})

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
		service := NewOnboardingService(&unitOfWorkStub{tx: &transactionStub{}})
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
		service := NewOnboardingService(&unitOfWorkStub{tx: tx})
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
		service := NewOnboardingService(&unitOfWorkStub{err: failure})
		if err := service.PrepareDefaultCategories(context.Background(), "user-1"); !errors.Is(err, failure) {
			t.Fatalf("prepare error = %v", err)
		}
	})

}
