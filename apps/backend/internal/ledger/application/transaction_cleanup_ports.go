package application

import (
	"context"
)

type TransactionCleanupStore interface {
	CleanupExpiredTransactions(context.Context, int) (int64, error)
}
