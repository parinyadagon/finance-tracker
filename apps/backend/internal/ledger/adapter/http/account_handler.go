package ledgerhttp

import (
	"context"
	"errors"
	"net/http"

	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type AccountUseCase interface {
	CreateAccount(context.Context, string, ledgerapplication.CreateAccountInput) (ledgerapplication.AccountResult, error)
	UpdateAccount(context.Context, string, string, ledgerapplication.UpdateAccountInput) (ledgerapplication.AccountResult, error)
	ListActiveAccounts(context.Context, string) ([]ledgerapplication.AccountResult, error)
}

func RegisterAccounts(server *echo.Echo, ledger AccountUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/accounts", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		accounts, err := ledger.ListActiveAccounts(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		response := make([]AccountSummaryResponse, len(accounts))
		for index := range accounts {
			response[index] = accountSummary(accounts[index])
		}
		return c.JSON(http.StatusOK, response)
	})
	server.POST("/api/accounts", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CreateAccountRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		input, err := accountInput(request.Name, request.Type, request.OpeningBalanceMinor, request.TrackingStartDate)
		if err != nil {
			return err
		}
		result, err := ledger.CreateAccount(c.Request().Context(), owner, input)
		if err != nil {
			return publicLedgerError(err)
		}
		return c.JSON(http.StatusCreated, accountSummary(result))
	})
	server.PATCH("/api/accounts/:id", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		accountID := c.Param("id")
		if !uuidPathPattern.MatchString(accountID) {
			return echo.ErrNotFound
		}
		var request UpdateAccountRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		input, err := accountInput(request.Name, request.Type, request.OpeningBalanceMinor, request.TrackingStartDate)
		if err != nil {
			return err
		}
		result, err := ledger.UpdateAccount(c.Request().Context(), owner, accountID,
			ledgerapplication.UpdateAccountInput{CreateAccountInput: input, Version: request.Version})
		if err != nil {
			var conflict *ledgerapplication.AccountConflictError
			if errors.As(err, &conflict) {
				return c.JSON(http.StatusConflict, AccountConflictResponse{
					Code: "RESOURCE_CONFLICT", Message: http.StatusText(http.StatusConflict),
					FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"),
					CurrentVersion: conflict.Current.Version, CurrentAccount: accountSummary(conflict.Current),
				})
			}
			return publicLedgerError(err)
		}
		return c.JSON(http.StatusOK, accountSummary(result))
	})
}
