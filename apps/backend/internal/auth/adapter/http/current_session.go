package authhttp

import (
	"context"
	"errors"
	"net/http"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type CurrentSessionLookup interface {
	Lookup(context.Context, string) (application.CurrentSession, error)
}

func RegisterCurrentSession(server *echo.Echo, lookup CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/auth/session", func(c *echo.Context) error {
		cookie, err := c.Cookie(cookies.SessionName(c.Request()))
		if err != nil {
			return echo.ErrUnauthorized
		}
		current, err := lookup.Lookup(c.Request().Context(), cookie.Value)
		if err != nil {
			if errors.Is(err, application.ErrUnauthenticated) {
				c.SetCookie(cookies.ExpiredSession(c.Request()))
				c.SetCookie(cookies.ExpiredCSRF(c.Request()))
				return echo.ErrUnauthorized
			}
			return err
		}
		return c.JSON(http.StatusOK, CurrentSessionResponse{
			Username: current.Username,
			Email:    current.Email,
		})
	})
}
