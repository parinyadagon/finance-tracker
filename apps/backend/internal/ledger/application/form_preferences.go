package application

import (
	"context"
	"finance-tracker/apps/api/internal/ledger/domain"
)

type FormPreferencesResult struct {
	LastAccountID *string
	CategoryIDs   []string
}
type FormPreferencesReader interface {
	ReadFormPreferences(context.Context, domain.UserID, domain.CategoryType) (FormPreferencesResult, error)
}
type FormPreferencesService struct{ reader FormPreferencesReader }

func NewFormPreferencesService(reader FormPreferencesReader) *FormPreferencesService {
	return &FormPreferencesService{reader: reader}
}
func (s *FormPreferencesService) ReadFormPreferences(ctx context.Context, rawOwner, rawType string) (FormPreferencesResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return FormPreferencesResult{}, err
	}
	kind := domain.CategoryType(rawType)
	if kind != domain.CategoryTypeIncome && kind != domain.CategoryTypeExpense {
		return FormPreferencesResult{}, &ValidationError{FieldErrors: map[string][]string{"type": {"invalid"}}}
	}
	return s.reader.ReadFormPreferences(ctx, owner, kind)
}
