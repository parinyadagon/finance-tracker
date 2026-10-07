package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type categorizedTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
}
