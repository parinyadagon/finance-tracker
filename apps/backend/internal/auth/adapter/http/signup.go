package authhttp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"strings"
	"time"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

const maxSignUpRequestBytes int64 = 16 << 10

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
		if err := decodeSignUpRequest(c.Response(), c.Request(), &request); err != nil {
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
		result, err := signUp.SignUp(c.Request().Context(), application.SignUpCommand{
			Username:  request.Username,
			Email:     request.Email,
			Password:  request.Password,
			ClientIP:  clientIP,
			RequestID: c.Response().Header().Get("X-Request-ID"),
		})
		if err != nil {
			var validation *application.ValidationError
			var limited *application.RateLimitedError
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
		c.SetCookie(cookies.Session(c.Request(), result.SessionToken, time.Now().Add(30*24*time.Hour)))
		return c.JSON(http.StatusCreated, SignUpResponse{Username: result.Username, Email: result.Email})
	})
}

func decodeSignUpRequest(response http.ResponseWriter, request *http.Request, destination *SignUpRequest) error {
	request.Body = http.MaxBytesReader(response, request.Body, maxSignUpRequestBytes)
	decoder := json.NewDecoder(request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("request body must contain exactly one JSON object")
	}
	return nil
}

func canonicalClientIP(request *http.Request, trustForwarded bool) (string, error) {
	if trustForwarded {
		forwarded := strings.TrimSpace(request.Header.Get("X-Forwarded-For"))
		if forwarded == "" || strings.Contains(forwarded, ",") {
			return "", echo.NewHTTPError(http.StatusBadRequest, "invalid forwarded client address")
		}
		parsed := net.ParseIP(forwarded)
		if parsed == nil {
			return "", echo.NewHTTPError(http.StatusBadRequest, "invalid forwarded client address")
		}
		return parsed.String(), nil
	}
	host, _, err := net.SplitHostPort(request.RemoteAddr)
	if err != nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "invalid client address")
	}
	parsed := net.ParseIP(host)
	if parsed == nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "invalid client address")
	}
	return parsed.String(), nil
}
