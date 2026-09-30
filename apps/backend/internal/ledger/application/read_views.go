package application

import (
	"context"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

// RecentTransactionLimit bounds the initial read view; full browsing is FT-12.
const RecentTransactionLimit = 20

type CategoryResult struct {
	ID, Name, Color, Icon string
	Version               int32
}

type TransactionResult struct {
	ID, Type                                     string
	AmountMinor                                  int64
	SourceAccountID, SourceAccountName           *string
	DestinationAccountID, DestinationAccountName *string
	CategoryID, CategoryName, Note               *string
	OccurredAt                                   time.Time
	Version                                      int32
}

type TransactionReader interface {
	ListActiveIncomeCategories(context.Context, domain.UserID) ([]CategoryResult, error)
	ListActiveExpenseCategories(context.Context, domain.UserID) ([]CategoryResult, error)
	ListRecentTransactions(context.Context, domain.UserID, int) ([]TransactionResult, error)
}

type ReadService struct{ reader TransactionReader }

func NewReadService(reader TransactionReader) *ReadService { return &ReadService{reader: reader} }

func (s *ReadService) ListActiveIncomeCategories(ctx context.Context, rawOwner string) ([]CategoryResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return nil, err
	}
	return s.reader.ListActiveIncomeCategories(ctx, owner)
}

func (s *ReadService) ListActiveExpenseCategories(ctx context.Context, rawOwner string) ([]CategoryResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return nil, err
	}
	return s.reader.ListActiveExpenseCategories(ctx, owner)
}

func (s *ReadService) ListRecentTransactions(ctx context.Context, rawOwner string) ([]TransactionResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return nil, err
	}
	return s.reader.ListRecentTransactions(ctx, owner, RecentTransactionLimit)
}
