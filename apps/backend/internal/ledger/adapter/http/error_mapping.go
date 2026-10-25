package ledgerhttp

import (
	"errors"
	"net/http"

	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"

	"github.com/labstack/echo/v5"
)

func publicLedgerError(err error) error {
	var validation *ledgerapplication.ValidationError
	if errors.As(err, &validation) {
		fields := make(map[string][]string)
		for name, codes := range validation.FieldErrors {
			switch name {
			case "accountType":
				fields["type"] = append([]string(nil), codes...)
			case "name", "trackingStartDate", "openingBalanceMinor", "version", "accountId":
				fields[name] = append([]string(nil), codes...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	if errors.Is(err, ledgerapplication.ErrOnboardingAlreadyCompleted) {
		return httpapi.NewPublicError(http.StatusConflict, "ONBOARDING_ALREADY_COMPLETED", nil)
	}
	if errors.Is(err, ledgerapplication.ErrOnboardingRequired) {
		return httpapi.NewPublicError(http.StatusConflict, "ONBOARDING_REQUIRED", nil)
	}
	if errors.Is(err, ledgerapplication.ErrAccountNameConflict) {
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{
			"name": {"duplicate"},
		})
	}
	if errors.Is(err, ledgerapplication.ErrAccountNotFound) {
		return echo.ErrNotFound
	}
	return err
}
