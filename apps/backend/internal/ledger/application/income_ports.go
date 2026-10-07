package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type IncomeTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	LockIncomeCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	InsertIncome(context.Context, domain.Transaction) error
	// The caller holds the account lock; check every balance instant, including future entries.
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkIncomeReferencesUsed(context.Context, domain.Transaction) error
}

// The callback returns commit=true only after the mutation and replay are complete.
// Replay returns false to release the transaction by rollback without business writes.
type IncomeUnitOfWork interface {
	WithinIncomeTransaction(context.Context, func(IncomeTransaction) (bool, error)) error
}
