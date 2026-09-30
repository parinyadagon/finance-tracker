package ledgerhttp

import (
	"context"
	"net/http"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type IncomeUseCase interface {
	CreateIncome(context.Context, string, string, application.CreateIncomeInput) (application.IncomeResult, error)
}

func RegisterIncome(server *echo.Echo, income IncomeUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/transactions/income", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CreateIncomeRequest
		if err := decodeAccountBody(c, &request); err != nil {
			return err
		}
		amount, occurred, key, err := parseTransactionFields(c, request.AmountMinor, request.OccurredAt)
		if err != nil {
			return err
		}
		result, err := income.CreateIncome(c.Request().Context(), owner, key, application.CreateIncomeInput{DestinationAccountID: request.DestinationAccountID, CategoryID: request.CategoryID, AmountMinor: amount, Note: request.Note, OccurredAt: occurred})
		if err != nil {
			return publicIncomeError(err)
		}
		return c.JSON(http.StatusCreated, IncomeResponse{ID: result.ID, Version: result.Version})
	})
}

func publicIncomeError(err error) error {
	return publicTransactionError(err, "destinationAccountId")
}
