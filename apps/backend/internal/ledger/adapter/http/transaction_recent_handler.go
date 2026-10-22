package ledgerhttp

import (
	"net/http"

	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

func recentTransactionsHandler(views ReadViewsUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) echo.HandlerFunc {
	return func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		transactions, err := views.ListRecentTransactions(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		result := make([]TransactionSummaryResponse, len(transactions))
		for i, t := range transactions {
			result[i] = transactionSummary(t)
		}
		return c.JSON(http.StatusOK, result)
	}
}
