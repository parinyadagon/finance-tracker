package authhttp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

const maxChangePasswordRequestBytes int64 = 16 << 10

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
		if err := decodeChangePasswordRequest(c.Response(), c.Request(), &request); err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				return httpapi.NewPublicError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", nil)
			}
			return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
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

func decodeChangePasswordRequest(
	response http.ResponseWriter,
	request *http.Request,
	destination *ChangePasswordRequest,
) error {
	request.Body = http.MaxBytesReader(response, request.Body, maxChangePasswordRequestBytes)
	decoder := json.NewDecoder(request.Body)
	var payload json.RawMessage
	if err := decoder.Decode(&payload); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("request body must contain exactly one JSON object")
	}
	trimmedPayload := bytes.TrimSpace(payload)
	if len(trimmedPayload) == 0 || trimmedPayload[0] != '{' {
		return errors.New("request body must contain a JSON object")
	}
	objectDecoder := json.NewDecoder(bytes.NewReader(trimmedPayload))
	objectDecoder.DisallowUnknownFields()
	return objectDecoder.Decode(destination)
}
