package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type TransactionDetailReader interface {
	ReadTransaction(context.Context, domain.UserID, domain.TransactionID) (TransactionDetailResult, error)
}
type TransactionEditTransaction interface {
	TransactionDetailReader
	ReadTransactionForUpdate(context.Context, domain.UserID, domain.TransactionID) (TransactionDetailResult, error)
	LockEditAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	LockEditCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	UpdateTransaction(context.Context, domain.Transaction) (bool, error)
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkEditedReferencesUsed(context.Context, domain.Transaction) error
}
type TransactionEditUnitOfWork interface {
	WithinTransactionEdit(context.Context, func(TransactionEditTransaction) error) error
}
