package ledgerhttp

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type TransactionEditUseCase interface {
	ReadTransaction(context.Context, string, string) (application.TransactionDetailResult, error)
	UpdateTransaction(context.Context, string, string, application.UpdateTransactionInput) (application.TransactionDetailResult, error)
}

func transactionUpdateHandler(service TransactionEditUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) echo.HandlerFunc {
	return func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		if !uuidPathPattern.MatchString(c.Param("id")) {
			return echo.ErrNotFound
		}
		var request UpdateTransactionRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		amount, amountErr := strconv.ParseInt(request.AmountMinor, 10, 64)
		occurred, timeErr := time.Parse(time.RFC3339Nano, request.OccurredAt)
		fields := map[string][]string{}
		if amountErr != nil || !transactionMoney.MatchString(request.AmountMinor) || !domain.AmountMinor(amount).Valid() {
			fields["amountMinor"] = []string{"invalid"}
		}
		if timeErr != nil {
			fields["occurredAt"] = []string{"invalid"}
		}
		if request.Version < 1 {
			fields["version"] = []string{"invalid"}
		}
		category := ""
		if request.CategoryID != nil {
			category = *request.CategoryID
		}
		if request.Type == "transfer" && request.CategoryID != nil {
			fields["categoryId"] = []string{"invalid"}
		}
		if len(fields) > 0 {
			return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
		}
		result, err := service.UpdateTransaction(c.Request().Context(), owner, c.Param("id"), application.UpdateTransactionInput{Type: request.Type, SourceAccountID: request.SourceAccountID, DestinationAccountID: request.DestinationAccountID, CategoryID: category, AmountMinor: amount, Note: request.Note, OccurredAt: occurred, Version: request.Version})
		if err != nil {
			var conflict *application.TransactionConflictError
			if errors.As(err, &conflict) {
				return c.JSON(http.StatusConflict, TransactionConflictResponse{Code: "RESOURCE_CONFLICT", Message: http.StatusText(http.StatusConflict), FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"), CurrentVersion: conflict.Current.Version, CurrentTransaction: transactionDetail(conflict.Current)})
			}
			return publicTransactionEditError(err)
		}
		return c.JSON(http.StatusOK, transactionDetail(result))
	}
}

func RegisterTransactionEdit(server *echo.Echo, service TransactionEditUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/transactions/:id", transactionDetailHandler(service, sessions, cookies))
	server.PATCH("/api/transactions/:id", transactionUpdateHandler(service, sessions, cookies))
}
