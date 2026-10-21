package application_test

import (
	"context"
	"testing"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
)

type formPreferencesReader struct {
	owner domain.UserID
	kind  domain.TransactionType
}

func (r *formPreferencesReader) ReadFormPreferences(_ context.Context, owner domain.UserID, kind domain.TransactionType) (application.FormPreferencesResult, error) {
	r.owner, r.kind = owner, kind
	id := "11111111-1111-4111-8111-111111111111"
	return application.FormPreferencesResult{LastAccountID: &id, CategoryIDs: []string{"category"}}, nil
}

func TestFormPreferencesUseAuthenticatedOwnerAndTransactionType(t *testing.T) {
	reader := &formPreferencesReader{}
	owner := "11111111-1111-4111-8111-111111111111"
	result, err := application.NewFormPreferencesService(reader).ReadFormPreferences(context.Background(), owner, "expense")
	if err != nil || string(reader.owner) != owner || reader.kind != domain.TransactionTypeExpense || result.LastAccountID == nil || len(result.CategoryIDs) != 1 {
		t.Fatalf("result=%#v reader=%#v err=%v", result, reader, err)
	}
}

func TestFormPreferencesRejectInvalidOwnerAndUnsupportedTypeBeforeReading(t *testing.T) {
	for _, input := range []struct{ owner, kind string }{{"", "expense"}, {"11111111-1111-4111-8111-111111111111", "adjustment"}, {"11111111-1111-4111-8111-111111111111", ""}} {
		reader := &formPreferencesReader{}
		result, err := application.NewFormPreferencesService(reader).ReadFormPreferences(context.Background(), input.owner, input.kind)
		if err == nil || reader.owner != "" || result.LastAccountID != nil {
			t.Fatalf("result=%#v reader=%#v err=%v", result, reader, err)
		}
	}
}
