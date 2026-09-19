package authhttp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"time"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

const maxLoginRequestBytes int64 = 16 << 10

type LoginUseCase interface {
	Login(context.Context, application.LoginCommand) (application.LoginResult, error)
}

func RegisterLogin(
	server *echo.Echo,
	login LoginUseCase,
	cookies webcookie.Policy,
	trustForwardedClientIP bool,
) {
	server.POST("/api/auth/login", func(c *echo.Context) error {
		var request LoginRequest
		if err := decodeLoginRequest(c.Response(), c.Request(), &request); err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				return httpapi.NewPublicError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", nil)
			}
			return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
		}
		clientIP, err := canonicalClientIP(c.Request(), trustForwardedClientIP)
		if err != nil {
			return err
		}
		var previousSessionToken string
		if cookie, cookieErr := c.Cookie(cookies.SessionName(c.Request())); cookieErr == nil {
			previousSessionToken = cookie.Value
		}
		result, err := login.Login(c.Request().Context(), application.LoginCommand{
			Identifier: request.Identifier, Password: request.Password,
			ClientIP: clientIP, RequestID: c.Response().Header().Get("X-Request-ID"),
			PreviousSessionToken: previousSessionToken,
		})
		if err != nil {
			var failed *application.LoginFailureError
			var limited *application.LoginRateLimitedError
			switch {
			case errors.As(err, &failed):
				if err := waitForLoginDelay(c.Request().Context(), failed.Delay); err != nil {
					return err
				}
				return httpapi.NewPublicError(http.StatusUnauthorized, "UNAUTHENTICATED", nil)
			case errors.As(err, &limited):
				if err := waitForLoginDelay(c.Request().Context(), limited.Delay); err != nil {
					return err
				}
				retryAfter := int(math.Ceil(limited.RetryAfter.Seconds()))
				if retryAfter < 1 {
					retryAfter = 1
				}
				c.Response().Header().Set("Retry-After", fmt.Sprintf("%d", retryAfter))
				return httpapi.NewPublicError(http.StatusTooManyRequests, "RATE_LIMITED", nil)
			default:
				return err
			}
		}
		c.SetCookie(cookies.Session(c.Request(), result.SessionToken, time.Now().Add(30*24*time.Hour)))
		return c.JSON(http.StatusOK, LoginResponse{Username: result.Username, Email: result.Email})
	})
}

func decodeLoginRequest(response http.ResponseWriter, request *http.Request, destination *LoginRequest) error {
	request.Body = http.MaxBytesReader(response, request.Body, maxLoginRequestBytes)
	decoder := json.NewDecoder(request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("request body must contain exactly one JSON object")
	}
	return nil
}

func waitForLoginDelay(ctx context.Context, delay time.Duration) error {
	if delay <= 0 {
		return nil
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
