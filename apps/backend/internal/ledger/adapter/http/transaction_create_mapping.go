package ledgerhttp

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/idempotency"

	"github.com/labstack/echo/v5"
)

var transactionMoney = regexp.MustCompile(`^[0-9]+$`)

func parseTransactionFields(c *echo.Context, rawAmount, rawOccurred string) (int64, time.Time, string, error) {
	amount, amountErr := strconv.ParseInt(rawAmount, 10, 64)
	occurred, timeErr := time.Parse(time.RFC3339Nano, rawOccurred)
	fields := map[string][]string{}
	if amountErr != nil || !transactionMoney.MatchString(rawAmount) || !domain.AmountMinor(amount).Valid() {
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
		return 0, time.Time{}, "", httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}

	return amount, occurred, keys[0], nil
}

func publicTransactionError(err error, accountField string, extraAccountFields ...string) error {
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := map[string][]string{}
		for name, codes := range validation.FieldErrors {
			for _, field := range extraAccountFields {
				if name == field {
					fields[name] = append([]string(nil), codes...)
				}
			}
			switch name {
			case accountField, "categoryId", "amountMinor", "note", "occurredAt", "idempotencyKey":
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
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{accountField: {"invalid"}})
	}
	if errors.Is(err, application.ErrCategoryNotFound) {
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{"categoryId": {"invalid"}})
	}
	return err
}
