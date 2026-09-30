package application_test

import (
	"context"
	"testing"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
)

type formPreferencesReader struct {
	owner domain.UserID
	kind  domain.CategoryType
}

func (r *formPreferencesReader) ReadFormPreferences(_ context.Context, owner domain.UserID, kind domain.CategoryType) (application.FormPreferencesResult, error) {
	r.owner, r.kind = owner, kind
	id := "11111111-1111-4111-8111-111111111111"
	return application.FormPreferencesResult{LastAccountID: &id, CategoryIDs: []string{"category"}}, nil
}

func TestFormPreferencesUseAuthenticatedOwnerAndTransactionType(t *testing.T) {
	reader := &formPreferencesReader{}
	owner := "11111111-1111-4111-8111-111111111111"
	result, err := application.NewFormPreferencesService(reader).ReadFormPreferences(context.Background(), owner, "expense")
	if err != nil || string(reader.owner) != owner || reader.kind != domain.CategoryTypeExpense || result.LastAccountID == nil || len(result.CategoryIDs) != 1 {
		t.Fatalf("result=%#v reader=%#v err=%v", result, reader, err)
	}
}
