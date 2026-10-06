package ledgerhttp

import (
	"context"
	"errors"
	"io"
	"net/http"

	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type OnboardingUseCase interface {
	PrepareDefaultCategories(context.Context, string) error
	CreateFirstAccount(context.Context, string, ledgerapplication.CreateFirstAccountInput) (ledgerapplication.AccountResult, error)
}

func RegisterOnboarding(server *echo.Echo, ledger OnboardingUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/onboarding/prepare", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		c.Request().Body = http.MaxBytesReader(c.Response(), c.Request().Body, maxLedgerRequestBytes)
		body, err := io.ReadAll(c.Request().Body)
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				return httpapi.NewPublicError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", nil)
			}
			return echo.ErrBadRequest
		}
		if len(body) != 0 {
			return echo.ErrBadRequest
		}
		if err := ledger.PrepareDefaultCategories(c.Request().Context(), owner); err != nil {
			return publicLedgerError(err)
		}
		return c.NoContent(http.StatusNoContent)
	})
	server.POST("/api/onboarding/complete", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CompleteOnboardingRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		input, err := accountInput(request.Name, request.Type, request.OpeningBalanceMinor, request.TrackingStartDate)
		if err != nil {
			return err
		}
		result, err := ledger.CreateFirstAccount(c.Request().Context(), owner, input)
		if err != nil {
			return publicLedgerError(err)
		}
		return c.JSON(http.StatusCreated, accountSummary(result))
	})
}
