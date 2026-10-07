package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type TransactionListReader interface {
	ListTransactions(context.Context, domain.UserID, TransactionListQuery) (TransactionPageResult, error)
	ReadFilterOptions(context.Context, domain.UserID) (TransactionFilterOptionsResult, error)
}
