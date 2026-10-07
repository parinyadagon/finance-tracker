package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type ExpenseTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	LockExpenseCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	InsertExpense(context.Context, domain.Transaction) error
	// The caller holds the account lock; check every balance instant, including future entries.
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkExpenseReferencesUsed(context.Context, domain.Transaction) error
}

// The callback returns commit=true only after the mutation and replay are complete.
// Replay returns false to release the transaction by rollback without business writes.
type ExpenseUnitOfWork interface {
	WithinExpenseTransaction(context.Context, func(ExpenseTransaction) (bool, error)) error
}
