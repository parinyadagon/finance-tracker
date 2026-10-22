package ledgerhttp

import (
	"net/http"

	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

func transactionDetailHandler(service TransactionEditUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) echo.HandlerFunc {
	return func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		if !uuidPathPattern.MatchString(c.Param("id")) {
			return echo.ErrNotFound
		}
		result, err := service.ReadTransaction(c.Request().Context(), owner, c.Param("id"))
		if err != nil {
			return publicTransactionEditError(err)
		}
		return c.JSON(http.StatusOK, transactionDetail(result))
	}
}
