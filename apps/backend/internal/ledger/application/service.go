package application

import (
	"context"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

var (
	ErrOnboardingAlreadyCompleted = errors.New("onboarding already completed")
	ErrOnboardingRequired         = errors.New("onboarding required")
	ErrAccountNameConflict        = errors.New("account name conflict")
	ErrAccountNotFound            = errors.New("account not found")
)

type AccountConflictError struct {
	Current AccountResult
}

func (e *AccountConflictError) Error() string { return "account version conflict" }

type ValidationError struct {
	FieldErrors map[string][]string
}

func (e *ValidationError) Error() string { return "ledger validation failed" }

type CreateFirstAccountInput struct {
	Name                string
	AccountType         string
	OpeningBalanceMinor int64
	TrackingStartDate   string
}

type CreateAccountInput = CreateFirstAccountInput

type UpdateAccountInput struct {
	CreateAccountInput
	Version int32
}

type AccountDraft struct {
	OwnerID             domain.UserID
	Name                domain.AccountName
	AccountType         domain.AccountType
	OpeningBalanceMinor domain.OpeningBalanceMinor
	TrackingStartDate   domain.LocalDate
}

type AccountResult struct {
	ID                  string
	Name                string
	AccountType         string
	OpeningBalanceMinor int64
	BalanceMinor        int64
	TrackingStartDate   string
	Version             int32
}

type Transaction interface {
	LockOwner(context.Context, domain.UserID) error
	HasAnyAccount(context.Context, domain.UserID) (bool, error)
	EnsureCategories(context.Context, domain.UserID, []CategorySeed) error
	InsertAccount(context.Context, AccountDraft) (AccountResult, error)
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	UpdateAccount(context.Context, domain.FinancialAccount) (AccountResult, error)
}

type UnitOfWork interface {
	WithinTransaction(context.Context, func(Transaction) error) error
}

type AccountReader interface {
	ListActiveAccounts(context.Context, domain.UserID) ([]AccountResult, error)
}

type Service struct {
	unitOfWork UnitOfWork
	accounts   AccountReader
}

func NewService(unitOfWork UnitOfWork, accounts AccountReader) *Service {
	return &Service{unitOfWork: unitOfWork, accounts: accounts}
}

func (s *Service) PrepareDefaultCategories(ctx context.Context, rawUserID string) error {
	ownerID, err := validatedOwnerID(rawUserID)
	if err != nil {
		return err
	}
	return s.withLockedOwner(ctx, ownerID, func(tx Transaction) error {
		return tx.EnsureCategories(ctx, ownerID, DefaultCategoryCatalog())
	})
}

func (s *Service) CreateFirstAccount(
	ctx context.Context,
	rawUserID string,
	input CreateFirstAccountInput,
) (AccountResult, error) {
	draft, err := newAccountDraft(rawUserID, input)
	if err != nil {
		return AccountResult{}, err
	}
	var created AccountResult
	err = s.withLockedOwner(ctx, draft.OwnerID, func(tx Transaction) error {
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

func (s *Service) CreateAccount(
	ctx context.Context,
	rawUserID string,
	input CreateAccountInput,
) (AccountResult, error) {
	draft, err := newAccountDraft(rawUserID, input)
	if err != nil {
		return AccountResult{}, err
	}
	var created AccountResult
	err = s.withLockedOwner(ctx, draft.OwnerID, func(tx Transaction) error {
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

func (s *Service) UpdateAccount(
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
	err = s.unitOfWork.WithinTransaction(ctx, func(tx Transaction) error {
		current, err := tx.LockAccount(ctx, draft.OwnerID, accountID)
		if err != nil {
			return err
		}
		updated, err := current.Edit(expected, draft.Name, draft.AccountType,
			draft.OpeningBalanceMinor, draft.TrackingStartDate)
		if errors.Is(err, domain.ErrAccountVersionConflict) {
			return &AccountConflictError{Current: accountResultFromDomain(current)}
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
		result, err = tx.UpdateAccount(ctx, updated)
		return err
	})
	if err != nil {
		return AccountResult{}, err
	}
	result.BalanceMinor = result.OpeningBalanceMinor
	return result, nil
}

func accountResultFromDomain(account domain.FinancialAccount) AccountResult {
	return AccountResult{
		ID: string(account.ID()), Name: account.Name().Value(), AccountType: string(account.Type()),
		OpeningBalanceMinor: int64(account.OpeningBalanceMinor()),
		BalanceMinor:        int64(account.OpeningBalanceMinor()),
		TrackingStartDate:   account.TrackingStartDate().String(), Version: int32(account.Version()),
	}
}

func newAccountDraft(rawUserID string, input CreateAccountInput) (AccountDraft, error) {
	ownerID, ownerErr := validatedOwnerID(rawUserID)
	name, nameErr := domain.NewAccountName(input.Name)
	accountType, typeErr := domain.ParseAccountType(input.AccountType)
	trackingStartDate, dateErr := parseLocalDate(input.TrackingStartDate)
	fieldErrors := make(map[string][]string)
	if ownerErr != nil {
		fieldErrors["userId"] = []string{"invalid"}
	}
	if nameErr != nil {
		fieldErrors["name"] = []string{"invalid"}
	}
	if typeErr != nil {
		fieldErrors["accountType"] = []string{"invalid"}
	}
	if dateErr != nil {
		fieldErrors["trackingStartDate"] = []string{"invalid"}
	}
	if len(fieldErrors) > 0 {
		return AccountDraft{}, &ValidationError{FieldErrors: fieldErrors}
	}
	return AccountDraft{
		OwnerID: ownerID, Name: name, AccountType: accountType,
		OpeningBalanceMinor: domain.NewOpeningBalanceMinor(input.OpeningBalanceMinor),
		TrackingStartDate:   trackingStartDate,
	}, nil
}

func (s *Service) ListActiveAccounts(ctx context.Context, rawUserID string) ([]AccountResult, error) {
	ownerID, err := validatedOwnerID(rawUserID)
	if err != nil {
		return nil, err
	}
	accounts, err := s.accounts.ListActiveAccounts(ctx, ownerID)
	if err != nil {
		return nil, err
	}
	for index := range accounts {
		accounts[index].BalanceMinor = accounts[index].OpeningBalanceMinor
	}
	return accounts, nil
}

func (s *Service) withLockedOwner(
	ctx context.Context,
	ownerID domain.UserID,
	operation func(Transaction) error,
) error {
	return s.unitOfWork.WithinTransaction(ctx, func(tx Transaction) error {
		if err := tx.LockOwner(ctx, ownerID); err != nil {
			return err
		}
		return operation(tx)
	})
}

func validatedOwnerID(raw string) (domain.UserID, error) {
	ownerID, err := domain.NewUserID(raw)
	if err != nil {
		return "", &ValidationError{FieldErrors: map[string][]string{"userId": {"invalid"}}}
	}
	return ownerID, nil
}

func parseLocalDate(raw string) (domain.LocalDate, error) {
	parsed, err := time.Parse("2006-01-02", raw)
	if err != nil || parsed.Format("2006-01-02") != raw {
		return domain.LocalDate{}, domain.ErrInvalidTrackingStartDate
	}
	return domain.NewLocalDate(parsed.Year(), parsed.Month(), parsed.Day())
}
