package ledgerhttp

import (
	"context"
	"errors"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type CurrentSessionLookup interface {
	Lookup(context.Context, string) (authapplication.CurrentSession, error)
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
