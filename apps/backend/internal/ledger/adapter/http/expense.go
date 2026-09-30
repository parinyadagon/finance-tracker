package ledgerhttp

import (
	"context"
	"net/http"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type ExpenseUseCase interface {
	CreateExpense(context.Context, string, string, application.CreateExpenseInput) (application.ExpenseResult, error)
}

func RegisterExpense(server *echo.Echo, expense ExpenseUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/transactions/expense", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CreateExpenseRequest
		if err := decodeAccountBody(c, &request); err != nil {
			return err
		}
		amount, occurred, key, err := parseTransactionFields(c, request.AmountMinor, request.OccurredAt)
		if err != nil {
			return err
		}
		result, err := expense.CreateExpense(c.Request().Context(), owner, key, application.CreateExpenseInput{SourceAccountID: request.SourceAccountID, CategoryID: request.CategoryID, AmountMinor: amount, Note: request.Note, OccurredAt: occurred})
		if err != nil {
			return publicExpenseError(err)
		}
		return c.JSON(http.StatusCreated, ExpenseResponse{ID: result.ID, Version: result.Version})
	})
}

func publicExpenseError(err error) error {
	return publicTransactionError(err, "sourceAccountId")
}
