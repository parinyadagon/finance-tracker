package ledgerhttp

import (
	"context"
	"errors"
	"net/http"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
)

type AdjustmentReasonUseCase interface {
	UpdateAdjustmentReason(context.Context, string, string, application.UpdateAdjustmentReasonInput) (application.TransactionDetailResult, error)
}

func RegisterAdjustmentReason(server *echo.Echo, service AdjustmentReasonUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.PATCH("/api/transactions/:id/adjustment-reason", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		if !uuidPathPattern.MatchString(c.Param("id")) {
			return echo.ErrNotFound
		}
		var request UpdateAdjustmentReasonRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		result, err := service.UpdateAdjustmentReason(c.Request().Context(), owner, c.Param("id"), application.UpdateAdjustmentReasonInput{Reason: request.Reason, Version: request.Version})
		if err != nil {
			var conflict *application.TransactionConflictError
			if errors.As(err, &conflict) {
				return c.JSON(http.StatusConflict, TransactionConflictResponse{Code: "RESOURCE_CONFLICT", Message: http.StatusText(http.StatusConflict), FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"), CurrentVersion: conflict.Current.Version, CurrentTransaction: transactionDetail(conflict.Current)})
			}
			return publicReconciliationError(err)
		}
		return c.JSON(http.StatusOK, transactionDetail(result))
	})
}
