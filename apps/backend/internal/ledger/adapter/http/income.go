package ledgerhttp

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/idempotency"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type IncomeUseCase interface {
	CreateIncome(context.Context, string, string, application.CreateIncomeInput) (application.IncomeResult, error)
}

var incomeMoney = regexp.MustCompile(`^[0-9]+$`)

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
		amount, amountErr := strconv.ParseInt(request.AmountMinor, 10, 64)
		occurred, timeErr := time.Parse(time.RFC3339Nano, request.OccurredAt)
		fields := map[string][]string{}
		if amountErr != nil || !incomeMoney.MatchString(request.AmountMinor) || !domain.AmountMinor(amount).Valid() {
			fields["amountMinor"] = []string{"invalid"}
		}
		if timeErr != nil {
			fields["occurredAt"] = []string{"invalid"}
		}
		keys := c.Request().Header.Values("Idempotency-Key")
		if len(keys) != 1 || !idempotency.ValidKey(keys[0]) {
			fields["idempotencyKey"] = []string{"invalid"}
		}
		if len(fields) > 0 {
			return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
		}
		result, err := income.CreateIncome(c.Request().Context(), owner, keys[0], application.CreateIncomeInput{DestinationAccountID: request.DestinationAccountID, CategoryID: request.CategoryID, AmountMinor: amount, Note: request.Note, OccurredAt: occurred})
		if err != nil {
			return publicIncomeError(err)
		}
		return c.JSON(http.StatusCreated, IncomeResponse{ID: result.ID, Version: result.Version})
	})
}

func publicIncomeError(err error) error {
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := map[string][]string{}
		for name, codes := range validation.FieldErrors {
			switch name {
			case "destinationAccountId", "categoryId", "amountMinor", "note", "occurredAt", "idempotencyKey":
				fields[name] = append([]string(nil), codes...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	if errors.Is(err, application.ErrIdempotencyConflict) {
		return httpapi.NewPublicError(http.StatusConflict, "IDEMPOTENCY_CONFLICT", nil)
	}
	// Missing, archived and cross-owner references share the same public validation.
	if errors.Is(err, application.ErrAccountNotFound) {
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{"destinationAccountId": {"invalid"}})
	}
	if errors.Is(err, application.ErrCategoryNotFound) {
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{"categoryId": {"invalid"}})
	}
	return err
}
