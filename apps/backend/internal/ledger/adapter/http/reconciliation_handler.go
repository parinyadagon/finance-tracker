package ledgerhttp

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/idempotency"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
)

type ReconciliationUseCase interface {
	Reconcile(context.Context, string, string, application.ReconcileInput) (application.ReconciliationResult, error)
}

var reconciliationMoney = regexp.MustCompile(`^-?[0-9]+$`)

func RegisterReconciliation(server *echo.Echo, service ReconciliationUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/accounts/:id/reconciliations", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request ReconcileAccountRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		actual, moneyErr := strconv.ParseInt(request.ActualBalanceMinor, 10, 64)
		occurred, timeErr := time.Parse(time.RFC3339Nano, request.OccurredAt)
		keys := c.Request().Header.Values("Idempotency-Key")
		fields := map[string][]string{}
		if moneyErr != nil || !reconciliationMoney.MatchString(request.ActualBalanceMinor) {
			fields["actualBalanceMinor"] = []string{"invalid"}
		}
		if timeErr != nil {
			fields["occurredAt"] = []string{"invalid"}
		}
		if len(keys) != 1 || !idempotency.ValidKey(keys[0]) {
			fields["idempotencyKey"] = []string{"invalid"}
		}
		if len(fields) != 0 {
			return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
		}
		result, err := service.Reconcile(c.Request().Context(), owner, keys[0], application.ReconcileInput{AccountID: c.Param("id"), ActualBalanceMinor: actual, OccurredAt: occurred, Reason: request.Reason})
		if err != nil {
			return publicReconciliationError(err)
		}
		snapshot := result.Snapshot()
		response := ReconciliationSnapshotResponse{AccountID: snapshot.AccountID, OccurredAt: snapshot.OccurredAt.UTC().Format(time.RFC3339Nano), CalculatedBalanceMinor: strconv.FormatInt(snapshot.CalculatedBalanceMinor, 10), ActualBalanceMinor: strconv.FormatInt(snapshot.ActualBalanceMinor, 10), DifferenceMinor: strconv.FormatInt(snapshot.DifferenceMinor, 10)}
		if adjustment, created := result.Adjustment(); created {
			return c.JSON(http.StatusCreated, ReconciliationCreatedResponse{ReconciliationSnapshotResponse: response, Status: "created", Adjustment: ReconciliationAdjustmentResponse{ID: adjustment.ID, Version: adjustment.Version}})
		}
		return c.JSON(http.StatusOK, ReconciliationNoOpResponse{ReconciliationSnapshotResponse: response, Status: "no-op"})
	})
}

func publicReconciliationError(err error) error {
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := map[string][]string{}
		for name, codes := range validation.FieldErrors {
			switch name {
			case "accountId", "actualBalanceMinor", "occurredAt", "reason", "version", "idempotencyKey":
				fields[name] = append([]string(nil), codes...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	if errors.Is(err, application.ErrIdempotencyConflict) {
		return httpapi.NewPublicError(http.StatusConflict, "IDEMPOTENCY_CONFLICT", nil)
	}
	if errors.Is(err, application.ErrTransactionNotFound) {
		return echo.ErrNotFound
	}
	return err
}
