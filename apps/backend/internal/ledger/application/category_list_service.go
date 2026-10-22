package application

import (
	"context"
)

type CategoryResult struct {
	ID, Name, Color, Icon string
	Version               int32
}

func (s *ReadService) ListActiveIncomeCategories(ctx context.Context, rawOwner string) ([]CategoryResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return nil, err
	}
	return s.reader.ListActiveIncomeCategories(ctx, owner)
}

func (s *ReadService) ListActiveExpenseCategories(ctx context.Context, rawOwner string) ([]CategoryResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return nil, err
	}
	return s.reader.ListActiveExpenseCategories(ctx, owner)
}
