package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type TransferTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	InsertTransfer(context.Context, domain.Transaction) error
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkTransferReferencesUsed(context.Context, domain.Transaction) error
}

type TransferUnitOfWork interface {
	WithinTransferTransaction(context.Context, func(TransferTransaction) (bool, error)) error
}
