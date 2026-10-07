package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type TransactionReader interface {
	ListActiveIncomeCategories(context.Context, domain.UserID) ([]CategoryResult, error)
	ListActiveExpenseCategories(context.Context, domain.UserID) ([]CategoryResult, error)
	ListRecentTransactions(context.Context, domain.UserID, int) ([]TransactionResult, error)
}
