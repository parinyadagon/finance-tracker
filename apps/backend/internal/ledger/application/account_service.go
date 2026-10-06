package application

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type AccountService struct {
	unitOfWork AccountUnitOfWork
	accounts   AccountReader
}

func NewAccountService(unitOfWork AccountUnitOfWork, accounts AccountReader) *AccountService {
	return &AccountService{unitOfWork: unitOfWork, accounts: accounts}
}

func (s *AccountService) CreateAccount(
	ctx context.Context,
	rawUserID string,
	input CreateAccountInput,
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
		if !exists {
			return ErrOnboardingRequired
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

func (s *AccountService) UpdateAccount(
	ctx context.Context,
	rawUserID string,
	rawAccountID string,
	input UpdateAccountInput,
) (AccountResult, error) {
	draft, err := newAccountDraft(rawUserID, input.CreateAccountInput)
	if err != nil {
		return AccountResult{}, err
	}
	accountID, err := domain.NewAccountID(rawAccountID)
	if err != nil {
		return AccountResult{}, ErrAccountNotFound
	}
	expected, err := domain.NewVersion(input.Version)
	if err != nil {
		return AccountResult{}, &ValidationError{FieldErrors: map[string][]string{"version": {"invalid"}}}
	}
	var result AccountResult
	err = s.unitOfWork.WithinTransaction(ctx, func(tx AccountTransaction) error {
		current, err := tx.LockAccount(ctx, draft.OwnerID, accountID)
		if err != nil {
			return err
		}
		updated, err := current.Edit(expected, draft.Name, draft.AccountType,
			draft.OpeningBalanceMinor, draft.TrackingStartDate)
		if errors.Is(err, domain.ErrAccountVersionConflict) {
			snapshot, readErr := tx.ReadAccount(ctx, draft.OwnerID, accountID)
			if readErr != nil {
				return readErr
			}
			return &AccountConflictError{Current: snapshot}
		}
		if errors.Is(err, domain.ErrOpeningBalanceLocked) {
			fields := make(map[string][]string)
			if current.OpeningBalanceMinor() != draft.OpeningBalanceMinor {
				fields["openingBalanceMinor"] = []string{"locked"}
			}
			if current.TrackingStartDate() != draft.TrackingStartDate {
				fields["trackingStartDate"] = []string{"locked"}
			}
			return &ValidationError{FieldErrors: fields}
		}
		if err != nil {
			return err
		}
		if err = tx.UpdateAccount(ctx, updated); err != nil {
			return err
		}
		result, err = tx.ReadAccount(ctx, draft.OwnerID, accountID)
		return err
	})
	if err != nil {
		return AccountResult{}, err
	}
	return result, nil
}

func (s *AccountService) ListActiveAccounts(ctx context.Context, rawUserID string) ([]AccountResult, error) {
	ownerID, err := validatedOwnerID(rawUserID)
	if err != nil {
		return nil, err
	}
	accounts, err := s.accounts.ListActiveAccounts(ctx, ownerID)
	if err != nil {
		return nil, err
	}
	return accounts, nil
}
