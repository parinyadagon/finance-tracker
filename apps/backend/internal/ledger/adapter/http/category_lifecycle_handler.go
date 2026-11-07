package ledgerhttp

import (
	"context"
	"errors"
	"net/http"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type CategoryLifecycleUseCase interface {
	ListManagedCategories(context.Context, string) ([]application.ManagedCategory, error)
	ReadManagedCategory(context.Context, string, string) (application.ManagedCategory, error)
	CreateCategory(context.Context, string, string, string, string, string) (application.ManagedCategory, error)
	EditCategory(context.Context, string, string, int32, string, string, string) (application.ManagedCategory, error)
	ArchiveCategory(context.Context, string, string, int32) (application.ManagedCategory, error)
	UnarchiveCategory(context.Context, string, string, int32) (application.ManagedCategory, error)
	DeleteCategory(context.Context, string, string, int32) error
}

func RegisterCategoryLifecycle(server *echo.Echo, service CategoryLifecycleUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/categories/management", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		result, err := service.ListManagedCategories(c.Request().Context(), owner)
		if err != nil {
			return categoryLifecycleError(c, err)
		}
		response := ManagedCategoriesResponse{Categories: make([]ManagedCategoryResponse, len(result))}
		for i := range result {
			response.Categories[i] = managedCategory(result[i])
		}
		return c.JSON(http.StatusOK, response)
	})
	server.POST("/api/categories", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CreateCategoryRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		result, err := service.CreateCategory(c.Request().Context(), owner, request.Type, request.Name, request.Color, request.Icon)
		return categoryLifecycleResponse(c, http.StatusCreated, result, err)
	})
	server.GET("/api/categories/:id", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		result, err := service.ReadManagedCategory(c.Request().Context(), owner, c.Param("id"))
		return categoryLifecycleResponse(c, http.StatusOK, result, err)
	})
	server.PATCH("/api/categories/:id", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request EditCategoryRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		result, err := service.EditCategory(c.Request().Context(), owner, c.Param("id"), request.Version, request.Name, request.Color, request.Icon)
		return categoryLifecycleResponse(c, http.StatusOK, result, err)
	})
	for _, action := range []string{"archive", "unarchive"} {
		server.POST("/api/categories/:id/"+action, func(c *echo.Context) error {
			owner, err := lifecycleOwner(c, sessions, cookies)
			if err != nil {
				return err
			}
			var request CategoryVersionRequest
			if err := decodeJSONBody(c, &request); err != nil {
				return err
			}
			var result application.ManagedCategory
			if action == "archive" {
				result, err = service.ArchiveCategory(c.Request().Context(), owner, c.Param("id"), request.Version)
			} else {
				result, err = service.UnarchiveCategory(c.Request().Context(), owner, c.Param("id"), request.Version)
			}
			return categoryLifecycleResponse(c, http.StatusOK, result, err)
		})
	}
	server.DELETE("/api/categories/:id", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CategoryVersionRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		if err := service.DeleteCategory(c.Request().Context(), owner, c.Param("id"), request.Version); err != nil {
			return categoryLifecycleError(c, err)
		}
		return c.NoContent(http.StatusNoContent)
	})
}
func managedCategory(c application.ManagedCategory) ManagedCategoryResponse {
	return ManagedCategoryResponse{ID: c.ID, Type: c.Type, Name: c.Name, Color: c.Color, Icon: c.Icon, Version: c.Version, Archived: c.Archived, SystemDefault: c.SystemDefault, HasBeenUsed: c.HasBeenUsed}
}
func categoryLifecycleResponse(c *echo.Context, status int, result application.ManagedCategory, err error) error {
	if err != nil {
		return categoryLifecycleError(c, err)
	}
	return c.JSON(status, ManagedCategorySnapshotResponse{Category: managedCategory(result)})
}
func categoryLifecycleError(c *echo.Context, err error) error {
	var conflict *application.ManagedCategoryConflictError
	if errors.As(err, &conflict) {
		return c.JSON(http.StatusConflict, ManagedCategoryConflictResponse{Code: "RESOURCE_CONFLICT", Message: http.StatusText(http.StatusConflict), FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"), CurrentVersion: conflict.Current.Version, CurrentCategory: managedCategory(conflict.Current)})
	}
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := make(map[string][]string)
		for field, codes := range validation.FieldErrors {
			switch field {
			case "type", "name", "color", "icon", "version", "categoryId":
				fields[field] = append([]string(nil), codes...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	if errors.Is(err, application.ErrCategoryNameConflict) {
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{"name": {"duplicate"}})
	}
	if errors.Is(err, application.ErrCategoryNotFound) {
		return echo.ErrNotFound
	}
	return publicLedgerError(err)
}
