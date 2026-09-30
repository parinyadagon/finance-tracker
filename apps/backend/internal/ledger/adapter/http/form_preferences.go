package ledgerhttp

import (
	"context"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
	"net/http"
)

type FormPreferencesUseCase interface {
	ReadFormPreferences(context.Context, string, string) (application.FormPreferencesResult, error)
}

func RegisterFormPreferences(server *echo.Echo, views FormPreferencesUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/transactions/form-preferences", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		result, err := views.ReadFormPreferences(c.Request().Context(), owner, c.QueryParam("type"))
		if err != nil {
			return publicLedgerError(err)
		}
		ids := result.CategoryIDs
		if ids == nil {
			ids = []string{}
		}
		return c.JSON(http.StatusOK, TransactionFormPreferencesResponse{LastAccountID: result.LastAccountID, CategoryIDs: ids})
	})
}
