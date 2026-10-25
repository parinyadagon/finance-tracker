package ledgerhttp

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
)

type AccountLifecycleUseCase interface {
	ListManagedAccounts(context.Context, string) (application.ManagedAccountsSnapshot, error)
	ArchiveAccount(context.Context, string, string, int32, int64) (application.ManagedAccountSnapshot, error)
	UnarchiveAccount(context.Context, string, string, int32) (application.ManagedAccountSnapshot, error)
	EditArchivedMetadata(context.Context, string, string, int32, string, string) (application.ManagedAccountSnapshot, error)
	DeleteAccount(context.Context, string, string, int32) error
}

func RegisterAccountLifecycle(server *echo.Echo, service AccountLifecycleUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/accounts/management", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		result, err := service.ListManagedAccounts(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		response := ManagedAccountsResponse{AsOf: result.AsOf.UTC().Format(time.RFC3339Nano), Accounts: make([]ManagedAccountResponse, len(result.Accounts))}
		for i := range result.Accounts {
			response.Accounts[i] = managedAccount(result.Accounts[i])
		}
		return c.JSON(http.StatusOK, response)
	})
	server.POST("/api/accounts/:id/archive", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request ArchiveAccountRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		amount, err := strconv.ParseInt(request.AcknowledgedBalanceMinor, 10, 64)
		if err != nil || !reconciliationMoney.MatchString(request.AcknowledgedBalanceMinor) {
			return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{"acknowledgedBalanceMinor": {"invalid"}})
		}
		result, err := service.ArchiveAccount(c.Request().Context(), owner, c.Param("id"), request.Version, amount)
		return lifecycleResponse(c, result, err)
	})
	server.POST("/api/accounts/:id/unarchive", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request AccountVersionRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		result, err := service.UnarchiveAccount(c.Request().Context(), owner, c.Param("id"), request.Version)
		return lifecycleResponse(c, result, err)
	})
	server.PATCH("/api/accounts/:id/archived-metadata", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request ArchivedAccountMetadataRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		result, err := service.EditArchivedMetadata(c.Request().Context(), owner, c.Param("id"), request.Version, request.Name, request.Type)
		return lifecycleResponse(c, result, err)
	})
	server.DELETE("/api/accounts/:id", func(c *echo.Context) error {
		owner, err := lifecycleOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request AccountVersionRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		err = service.DeleteAccount(c.Request().Context(), owner, c.Param("id"), request.Version)
		if err != nil {
			return lifecycleError(c, err)
		}
		return c.NoContent(http.StatusNoContent)
	})
}

func lifecycleOwner(c *echo.Context, sessions CurrentSessionLookup, cookies webcookie.Policy) (string, error) {
	owner, err := authenticatedOwner(c, sessions, cookies)
	if err != nil {
		return "", err
	}
	if !uuidPathPattern.MatchString(c.Param("id")) {
		return "", echo.ErrNotFound
	}
	return owner, nil
}

func managedAccount(account application.ManagedAccount) ManagedAccountResponse {
	return ManagedAccountResponse{AccountSummaryResponse: accountSummary(account.AccountResult), Archived: account.Archived}
}

func lifecycleResponse(c *echo.Context, result application.ManagedAccountSnapshot, err error) error {
	if err != nil {
		return lifecycleError(c, err)
	}
	return c.JSON(http.StatusOK, ManagedAccountSnapshotResponse{AsOf: result.AsOf.UTC().Format(time.RFC3339Nano), Account: managedAccount(result.Account)})
}

func lifecycleError(c *echo.Context, err error) error {
	var conflict *application.ManagedAccountConflictError
	if errors.As(err, &conflict) {
		return c.JSON(http.StatusConflict, ManagedAccountConflictResponse{Code: "RESOURCE_CONFLICT", Message: http.StatusText(http.StatusConflict), FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"), CurrentVersion: conflict.Current.Account.Version, Reason: conflict.Reason, AsOf: conflict.Current.AsOf.UTC().Format(time.RFC3339Nano), CurrentAccount: managedAccount(conflict.Current.Account)})
	}
	return publicLedgerError(err)
}
