package application

import (
	"context"
	"finance-tracker/apps/api/internal/ledger/domain"
	"time"
)

type TransactionLifecycleSnapshot struct {
	Detail    TransactionDetailResult
	Lifecycle domain.TransactionLifecycle
}

type TransactionLifecycleTransaction interface {
	ReadLifecycle(context.Context, domain.UserID, domain.TransactionID, bool) (TransactionLifecycleSnapshot, error)
	FindUndo(context.Context, domain.UserID, [32]byte) (TransactionLifecycleSnapshot, error)
	LockEditAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	DatabaseNow(context.Context) (time.Time, error)
	DeleteTransaction(context.Context, domain.UserID, domain.TransactionID, domain.Version, domain.TransactionLifecycle) (bool, error)
	RestoreTransaction(context.Context, domain.UserID, domain.TransactionID, domain.Version, [32]byte, domain.TransactionLifecycle) (bool, error)
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	TransactionDetailReader
}

type TransactionLifecycleUnitOfWork interface {
	WithinTransactionLifecycle(context.Context, func(TransactionLifecycleTransaction) error) error
}

type UndoTokenGenerator interface{ NewUndoToken() (string, error) }
type TransactionCleanupStore interface {
	CleanupExpiredTransactions(context.Context, int) (int64, error)
}
