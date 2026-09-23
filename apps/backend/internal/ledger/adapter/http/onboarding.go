package ledgerhttp

import (
	"context"
	"errors"
	"io"
	"net/http"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

const maxOnboardingRequestBytes int64 = 16 << 10

type CurrentSessionLookup interface {
	Lookup(context.Context, string) (authapplication.CurrentSession, error)
}

type LedgerUseCase interface {
	PrepareDefaultCategories(context.Context, string) error
	CreateFirstAccount(context.Context, string, ledgerapplication.CreateFirstAccountInput) (ledgerapplication.AccountResult, error)
	ListActiveAccounts(context.Context, string) ([]ledgerapplication.AccountResult, error)
}

func Register(server *echo.Echo, ledger LedgerUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/onboarding/prepare", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		c.Request().Body = http.MaxBytesReader(c.Response(), c.Request().Body, maxOnboardingRequestBytes)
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
			return err
		}
		return c.NoContent(http.StatusNoContent)
	})
}

func authenticatedOwner(c *echo.Context, sessions CurrentSessionLookup, cookies webcookie.Policy) (string, error) {
	cookie, err := c.Cookie(cookies.SessionName(c.Request()))
	if err != nil || cookie.Value == "" {
		return "", echo.ErrUnauthorized
	}
	current, err := sessions.Lookup(c.Request().Context(), cookie.Value)
	if err != nil {
		if errors.Is(err, authapplication.ErrUnauthenticated) {
			c.SetCookie(cookies.ExpiredSession(c.Request()))
			c.SetCookie(cookies.ExpiredCSRF(c.Request()))
			return "", echo.ErrUnauthorized
		}
		return "", err
	}
	if current.UserID == "" {
		return "", echo.ErrInternalServerError
	}
	return current.UserID, nil
}
