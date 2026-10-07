package ledgerhttp

import (
	"context"
	"errors"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
	"net/http"
	"time"
)

type TransactionLifecycleUseCase interface {
	DeleteTransaction(context.Context, string, string, int32) (application.DeleteTransactionResult, error)
	UndoTransaction(context.Context, string, string) (application.TransactionDetailResult, error)
}

func RegisterTransactionLifecycle(server *echo.Echo, service TransactionLifecycleUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.DELETE("/api/transactions/:id", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		if !uuidPathPattern.MatchString(c.Param("id")) {
			return echo.ErrNotFound
		}
		var request DeleteTransactionRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		if request.Version < 1 {
			return httpapi.NewPublicError(422, "VALIDATION_ERROR", map[string][]string{"version": {"invalid"}})
		}
		result, err := service.DeleteTransaction(c.Request().Context(), owner, c.Param("id"), request.Version)
		if err != nil {
			var conflict *application.TransactionConflictError
			if errors.As(err, &conflict) {
				return c.JSON(http.StatusConflict, TransactionConflictResponse{Code: "RESOURCE_CONFLICT", Message: http.StatusText(409), FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"), CurrentVersion: conflict.Current.Version, CurrentTransaction: transactionDetail(conflict.Current)})
			}
			return publicTransactionLifecycleError(err)
		}
		return c.JSON(200, DeleteTransactionResponse{UndoToken: result.UndoToken, UndoExpiresAt: result.UndoExpiresAt.UTC().Format(time.RFC3339Nano), ServerTime: result.ServerTime.UTC().Format(time.RFC3339Nano)})
	})
	server.POST("/api/transactions/undo", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request UndoTransactionRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		if _, err := application.UndoTokenHash(request.UndoToken); err != nil {
			return publicTransactionLifecycleError(err)
		}
		result, err := service.UndoTransaction(c.Request().Context(), owner, request.UndoToken)
		if err != nil {
			return publicTransactionLifecycleError(err)
		}
		return c.JSON(200, transactionDetail(result))
	})
}
func publicTransactionLifecycleError(err error) error {
	if errors.Is(err, domain.ErrUndoExpired) {
		return httpapi.NewPublicError(410, "UNDO_EXPIRED", nil)
	}
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := map[string][]string{}
		for _, key := range []string{"version", "undoToken", "amountMinor"} {
			if v, ok := validation.FieldErrors[key]; ok {
				fields[key] = append([]string(nil), v...)
			}
		}
		return httpapi.NewPublicError(422, "VALIDATION_ERROR", fields)
	}
	return publicTransactionEditError(err)
}
