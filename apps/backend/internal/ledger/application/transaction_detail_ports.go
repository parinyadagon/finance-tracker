package application

import (
	"context"
	"finance-tracker/apps/api/internal/ledger/domain"
)

type TransactionDetailReader interface {
	ReadTransaction(context.Context, domain.UserID, domain.TransactionID) (TransactionDetailResult, error)
}
