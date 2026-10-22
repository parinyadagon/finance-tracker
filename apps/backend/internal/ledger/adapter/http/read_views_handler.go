package ledgerhttp

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type ReadViewsUseCase interface {
	ListActiveIncomeCategories(context.Context, string) ([]application.CategoryResult, error)
	ListActiveExpenseCategories(context.Context, string) ([]application.CategoryResult, error)
	ListRecentTransactions(context.Context, string) ([]application.TransactionResult, error)
}

func RegisterReadViews(server *echo.Echo, views ReadViewsUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/categories/income", incomeCategoriesHandler(views, sessions, cookies))
	server.GET("/api/categories/expense", expenseCategoriesHandler(views, sessions, cookies))
	server.GET("/api/transactions/recent", recentTransactionsHandler(views, sessions, cookies))
}
