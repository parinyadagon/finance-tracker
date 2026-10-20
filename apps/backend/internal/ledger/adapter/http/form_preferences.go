package ledgerhttp

import (
	"context"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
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
		types := c.QueryParams()["type"]
		if len(types) != 1 || (types[0] != "income" && types[0] != "expense" && types[0] != "transfer") {
			return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{"type": {"invalid"}})
		}
		result, err := views.ReadFormPreferences(c.Request().Context(), owner, types[0])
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
