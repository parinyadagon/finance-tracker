package authhttp

import (
	"context"
	"errors"
	"net/http"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type ChangePasswordUseCase interface {
	ChangePassword(context.Context, application.ChangePasswordCommand) error
}

func RegisterChangePassword(server *echo.Echo, changePassword ChangePasswordUseCase, cookies webcookie.Policy) {
	server.POST("/api/auth/change-password", func(c *echo.Context) error {
		cookie, err := c.Cookie(cookies.SessionName(c.Request()))
		if err != nil || cookie.Value == "" {
			return echo.ErrUnauthorized
		}
		var request ChangePasswordRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		if err := changePassword.ChangePassword(c.Request().Context(), application.ChangePasswordCommand{
			SessionTokenHash: application.HashSessionToken(cookie.Value),
			Password:         request.Password,
			RequestID:        c.Response().Header().Get("X-Request-ID"),
		}); err != nil {
			if errors.Is(err, application.ErrUnauthenticated) {
				c.SetCookie(cookies.ExpiredSession(c.Request()))
				c.SetCookie(cookies.ExpiredCSRF(c.Request()))
				return echo.ErrUnauthorized
			}
			var validation *application.ValidationError
			if errors.As(err, &validation) {
				return httpapi.NewPublicError(
					http.StatusUnprocessableEntity,
					"VALIDATION_ERROR",
					validation.FieldErrors,
				)
			}
			return err
		}
		c.SetCookie(cookies.ExpiredSession(c.Request()))
		c.SetCookie(cookies.ExpiredCSRF(c.Request()))
		return c.NoContent(http.StatusNoContent)
	})
}
