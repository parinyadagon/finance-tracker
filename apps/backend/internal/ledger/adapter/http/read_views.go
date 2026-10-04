package ledgerhttp

import (
	"context"
	"net/http"
	"strconv"
	"time"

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
	server.GET("/api/categories/income", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		categories, err := views.ListActiveIncomeCategories(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		result := make([]IncomeCategoryResponse, len(categories))
		for i, category := range categories {
			result[i] = IncomeCategoryResponse{ID: category.ID, Name: category.Name, Color: category.Color, Icon: category.Icon, Version: category.Version}
		}
		return c.JSON(http.StatusOK, result)
	})
	server.GET("/api/categories/expense", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		categories, err := views.ListActiveExpenseCategories(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		result := make([]ExpenseCategoryResponse, len(categories))
		for i, category := range categories {
			result[i] = ExpenseCategoryResponse{ID: category.ID, Name: category.Name, Color: category.Color, Icon: category.Icon, Version: category.Version}
		}
		return c.JSON(http.StatusOK, result)
	})
	server.GET("/api/transactions/recent", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		transactions, err := views.ListRecentTransactions(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		result := make([]TransactionSummaryResponse, len(transactions))
		for i, t := range transactions {
			result[i] = transactionSummary(t)
		}
		return c.JSON(http.StatusOK, result)
	})
}

func transactionSummary(t application.TransactionResult) TransactionSummaryResponse {
	return TransactionSummaryResponse{ID: t.ID, Type: t.Type, AmountMinor: strconv.FormatInt(t.AmountMinor, 10),
		SourceAccountID: t.SourceAccountID, SourceAccountName: t.SourceAccountName, DestinationAccountID: t.DestinationAccountID, DestinationAccountName: t.DestinationAccountName,
		CategoryID: t.CategoryID, CategoryName: t.CategoryName, Note: t.Note, OccurredAt: t.OccurredAt.UTC().Format(time.RFC3339Nano), Version: t.Version}
}
