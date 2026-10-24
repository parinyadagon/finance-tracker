package application

import (
	"context"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type ReconciliationTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	DatabaseNow(context.Context) (time.Time, error)
	BalanceAt(context.Context, domain.UserID, domain.AccountID, time.Time) (domain.BalanceMinor, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	InsertAdjustment(context.Context, domain.Transaction) error
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkAdjustmentReferencesUsed(context.Context, domain.Transaction) error
}

type ReconciliationUnitOfWork interface {
	WithinReconciliation(context.Context, func(ReconciliationTransaction) (bool, error)) error
}
