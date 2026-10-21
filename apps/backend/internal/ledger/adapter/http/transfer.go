package ledgerhttp

import (
	"context"
	"net/http"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
)

type TransferUseCase interface {
	CreateTransfer(context.Context, string, string, application.CreateTransferInput) (application.TransferResult, error)
}

func RegisterTransfer(server *echo.Echo, service TransferUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/transactions/transfer", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CreateTransferRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		amount, occurred, key, err := parseTransactionFields(c, request.AmountMinor, request.OccurredAt)
		if err != nil {
			return err
		}
		result, err := service.CreateTransfer(c.Request().Context(), owner, key, application.CreateTransferInput{
			SourceAccountID: request.SourceAccountID, DestinationAccountID: request.DestinationAccountID, AmountMinor: amount, Note: request.Note, OccurredAt: occurred})
		if err != nil {
			return publicTransactionError(err, "sourceAccountId", "destinationAccountId")
		}
		return c.JSON(http.StatusCreated, TransferResponse{ID: result.ID, Version: result.Version})
	})
}
