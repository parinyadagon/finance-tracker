package application

import (
	"context"
)

type OnboardingService struct {
	unitOfWork AccountUnitOfWork
}

func NewOnboardingService(unitOfWork AccountUnitOfWork) *OnboardingService {
	return &OnboardingService{unitOfWork: unitOfWork}
}

func (s *OnboardingService) PrepareDefaultCategories(ctx context.Context, rawUserID string) error {
	ownerID, err := validatedOwnerID(rawUserID)
	if err != nil {
		return err
	}
	return withLockedOwner(ctx, s.unitOfWork, ownerID, func(tx AccountTransaction) error {
		return tx.EnsureCategories(ctx, ownerID, DefaultCategoryCatalog())
	})
}

func (s *OnboardingService) CreateFirstAccount(
	ctx context.Context,
	rawUserID string,
	input CreateFirstAccountInput,
) (AccountResult, error) {
	draft, err := newAccountDraft(rawUserID, input)
	if err != nil {
		return AccountResult{}, err
	}
	var created AccountResult
	err = withLockedOwner(ctx, s.unitOfWork, draft.OwnerID, func(tx AccountTransaction) error {
		exists, err := tx.HasAnyAccount(ctx, draft.OwnerID)
		if err != nil {
			return err
		}
		if exists {
			return ErrOnboardingAlreadyCompleted
		}
		if err := tx.EnsureCategories(ctx, draft.OwnerID, DefaultCategoryCatalog()); err != nil {
			return err
		}
		created, err = tx.InsertAccount(ctx, draft)
		return err
	})
	if err != nil {
		return AccountResult{}, err
	}
	created.BalanceMinor = created.OpeningBalanceMinor
	return created, nil
}
