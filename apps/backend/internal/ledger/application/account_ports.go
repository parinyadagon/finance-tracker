package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type AccountTransaction interface {
	LockOwner(context.Context, domain.UserID) error
	HasAnyAccount(context.Context, domain.UserID) (bool, error)
	EnsureCategories(context.Context, domain.UserID, []CategorySeed) error
	InsertAccount(context.Context, AccountDraft) (AccountResult, error)
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	UpdateAccount(context.Context, domain.FinancialAccount) error
	ReadAccount(context.Context, domain.UserID, domain.AccountID) (AccountResult, error)
}

type AccountUnitOfWork interface {
	WithinTransaction(context.Context, func(AccountTransaction) error) error
}

type AccountReader interface {
	ListActiveAccounts(context.Context, domain.UserID) ([]AccountResult, error)
}
