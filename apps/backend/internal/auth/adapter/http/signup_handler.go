package authhttp

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type SignUpUseCase interface {
	Availability() bool
	SignUp(context.Context, application.SignUpCommand) (application.SignUpResult, error)
}

func RegisterSignUp(
	server *echo.Echo,
	signUp SignUpUseCase,
	currentSession CurrentSessionLookup,
	cookies webcookie.Policy,
	trustForwardedClientIP bool,
) {
	server.GET("/api/auth/sign-up", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, SignUpAvailabilityResponse{Enabled: signUp.Availability()})
	})
	server.POST("/api/auth/sign-up", func(c *echo.Context) error {
		if !signUp.Availability() {
			return httpapi.NewPublicError(http.StatusForbidden, "SIGNUP_DISABLED", nil)
		}
		if cookie, err := c.Cookie(cookies.SessionName(c.Request())); err == nil {
			if currentSession == nil {
				return echo.ErrInternalServerError
			}
			_, lookupErr := currentSession.Lookup(c.Request().Context(), cookie.Value)
			switch {
			case lookupErr == nil:
				return httpapi.NewPublicError(http.StatusConflict, "ALREADY_AUTHENTICATED", nil)
			case errors.Is(lookupErr, application.ErrUnauthenticated):
			default:
				return lookupErr
			}
		}
		var request SignUpRequest
		if err := decodeJSONBody(c, &request); err != nil {
			return err
		}
		clientIP, err := canonicalClientIP(c.Request(), trustForwardedClientIP)
		if err != nil {
			return err
		}
		result, err := signUp.SignUp(c.Request().Context(), application.SignUpCommand{
			Username:  request.Username,
			Email:     request.Email,
			Password:  request.Password,
			ClientIP:  clientIP,
			RequestID: c.Response().Header().Get("X-Request-ID"),
		})
		if err != nil {
			var validation *application.ValidationError
			var limited *application.SignUpRateLimitedError
			switch {
			case errors.As(err, &validation):
				return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", validation.FieldErrors)
			case errors.As(err, &limited):
				retryAfter := int(math.Ceil(limited.RetryAfter.Seconds()))
				if retryAfter < 1 {
					retryAfter = 1
				}
				c.Response().Header().Set("Retry-After", fmt.Sprintf("%d", retryAfter))
				return httpapi.NewPublicError(http.StatusTooManyRequests, "RATE_LIMITED", nil)
			case errors.Is(err, application.ErrSignUpDisabled):
				return httpapi.NewPublicError(http.StatusForbidden, "SIGNUP_DISABLED", nil)
			default:
				return err
			}
		}
		c.SetCookie(cookies.Session(c.Request(), result.SessionToken, result.ExpiresAt))
		return c.JSON(http.StatusCreated, SignUpResponse{Username: result.Username, Email: result.Email})
	})
}
