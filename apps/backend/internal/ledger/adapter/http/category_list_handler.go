package ledgerhttp

import (
	"net/http"

	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

func incomeCategoriesHandler(views ReadViewsUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) echo.HandlerFunc {
	return func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		categories, err := views.ListActiveIncomeCategories(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		result := make([]IncomeCategoryResponse, len(categories))
		for i, category := range categories {
			result[i] = IncomeCategoryResponse{ID: category.ID, Name: category.Name, Color: category.Color, Icon: category.Icon, Version: category.Version}
		}
		return c.JSON(http.StatusOK, result)
	}
}

func expenseCategoriesHandler(views ReadViewsUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) echo.HandlerFunc {
	return func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		categories, err := views.ListActiveExpenseCategories(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		result := make([]ExpenseCategoryResponse, len(categories))
		for i, category := range categories {
			result[i] = ExpenseCategoryResponse{ID: category.ID, Name: category.Name, Color: category.Color, Icon: category.Icon, Version: category.Version}
		}
		return c.JSON(http.StatusOK, result)
	}
}
