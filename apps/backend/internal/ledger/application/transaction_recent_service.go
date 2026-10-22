package application

import (
	"context"
	"time"
)

// RecentTransactionLimit bounds the initial read view; full browsing is FT-12.
const RecentTransactionLimit = 20

type TransactionResult struct {
	ID, Type                                     string
	AmountMinor                                  int64
	SourceAccountID, SourceAccountName           *string
	DestinationAccountID, DestinationAccountName *string
	CategoryID, CategoryName, Note               *string
	OccurredAt                                   time.Time
	Version                                      int32
}

func (s *ReadService) ListRecentTransactions(ctx context.Context, rawOwner string) ([]TransactionResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return nil, err
	}
	return s.reader.ListRecentTransactions(ctx, owner, RecentTransactionLimit)
}
