package authhttp

import (
	"context"
	"net/http"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type LogoutUseCase interface {
	Logout(context.Context, application.LogoutCommand) (application.LogoutResult, error)
}

func RegisterLogout(server *echo.Echo, logout LogoutUseCase, cookies webcookie.Policy) {
	server.POST("/api/auth/logout", func(c *echo.Context) error {
		cookie, err := c.Cookie(cookies.SessionName(c.Request()))
		if err == nil {
			if _, err := logout.Logout(c.Request().Context(), application.LogoutCommand{
				SessionTokenHash: application.HashSessionToken(cookie.Value),
				RequestID:        c.Response().Header().Get("X-Request-ID"),
			}); err != nil {
				return err
			}
		}
		c.SetCookie(cookies.ExpiredSession(c.Request()))
		c.SetCookie(cookies.ExpiredCSRF(c.Request()))
		return c.NoContent(http.StatusNoContent)
	})
}
