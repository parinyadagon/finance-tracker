package httpapi

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"

	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type SecurityOptions struct {
	Cookies        webcookie.Policy
	TrustedOrigins []string
	Maintenance    bool
}

type PublicError struct {
	status      int
	code        string
	fieldErrors map[string][]string
	cause       error
}

func NewPublicError(status int, code string, fieldErrors map[string][]string) PublicError {
	return PublicError{status: status, code: code, fieldErrors: fieldErrors}
}

func (e PublicError) Unwrap() error { return e.cause }

func (e PublicError) Format(state fmt.State, verb rune) { _, _ = io.WriteString(state, e.code) }

func (e PublicError) Error() string       { return e.code }
func (e PublicError) HTTPStatusCode() int { return e.status }

func New(checker *health.Checker, logger *slog.Logger, security SecurityOptions) *echo.Echo {
	e := echo.New()
	e.HTTPErrorHandler = func(c *echo.Context, err error) {
		response, _ := echo.UnwrapResponse(c.Response())
		if response != nil && response.Committed {
			return
		}
		status := echo.StatusCode(err)
		code := "INTERNAL_ERROR"
		fieldErrors := map[string][]string{}
		var publicError PublicError
		if errors.As(err, &publicError) {
			status = publicError.status
			code = publicError.code
			if publicError.fieldErrors != nil {
				fieldErrors = publicError.fieldErrors
			}
		} else {
			switch status {
			case http.StatusBadRequest:
				code = "BAD_REQUEST"
			case http.StatusUnauthorized:
				code = "UNAUTHENTICATED"
			case http.StatusForbidden:
				code = "FORBIDDEN"
			case http.StatusNotFound:
				code = "NOT_FOUND"
			case http.StatusMethodNotAllowed:
				code = "METHOD_NOT_ALLOWED"
			case http.StatusUnprocessableEntity:
				code = "VALIDATION_ERROR"
			case http.StatusTooManyRequests:
				code = "RATE_LIMITED"
			case http.StatusServiceUnavailable:
				code = "SERVICE_NOT_READY"
			default:
				status = http.StatusInternalServerError
			}
		}
		_ = c.JSON(status, ErrorResponse{
			Code: code, Message: http.StatusText(status),
			FieldErrors: fieldErrors,
			RequestID:   c.Response().Header().Get("X-Request-ID"),
		})
	}
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) (err error) {
			response := echo.NewResponse(c.Response(), logger)
			c.SetResponse(response)
			requestID := rand.Text()
			response.Header().Set("X-Request-ID", requestID)
			response.Header().Set("Cache-Control", "no-store")
			response.Header().Set("X-Content-Type-Options", "nosniff")
			start := time.Now()
			defer func() {
				if recover() != nil {
					err = diagnostics.Failure(diagnostics.HTTPPanic, nil)
				}
				failure := err
				if err != nil {
					e.HTTPErrorHandler(c, err)
					err = nil
				}
				route := routeForLog(c.RouteInfo().Path)
				attrs := []slog.Attr{slog.String("requestId", requestID), slog.String("route", route),
					slog.Int("status", response.Status), slog.Int64("durationMs", time.Since(start).Milliseconds())}
				var publicError PublicError
				failureStatus := echo.StatusCode(failure)
				internal := failure != nil && (failureStatus == 0 || failureStatus >= http.StatusInternalServerError || response.Status >= http.StatusInternalServerError)
				if errors.As(failure, &publicError) {
					internal = publicError.cause != nil || publicError.status == http.StatusInternalServerError
				}
				if internal {
					attrs = append(attrs, slog.Any("diagnostic", diagnostics.Inspect(failure, diagnostics.HTTPRequest)))
				}
				logger.LogAttrs(c.Request().Context(), slog.LevelInfo, "http_request", attrs...)
			}()
			return next(c)
		}
	})
	trustedOrigins := make(map[string]struct{}, len(security.TrustedOrigins))
	for _, origin := range security.TrustedOrigins {
		trustedOrigins[origin] = struct{}{}
	}
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			if !security.Maintenance || c.Request().URL.Path == "/api/health/live" ||
				c.Request().URL.Path == "/api/health/ready" {
				return next(c)
			}
			return NewPublicError(http.StatusServiceUnavailable, "SERVICE_MAINTENANCE", nil)
		}
	})
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			if !unsafeMethod(c.Request().Method) || c.RouteInfo().Method != c.Request().Method {
				return next(c)
			}
			if _, ok := trustedOrigins[c.Request().Header.Get("Origin")]; !ok {
				return NewPublicError(http.StatusForbidden, "REQUEST_ORIGIN_INVALID", nil)
			}
			if site := c.Request().Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
				return NewPublicError(http.StatusForbidden, "REQUEST_ORIGIN_INVALID", nil)
			}
			cookieName := security.Cookies.CSRFName(c.Request())
			cookie, err := c.Cookie(cookieName)
			headerToken := c.Request().Header.Get("X-CSRF-Token")
			if err != nil || !validCSRFToken(cookie.Value) || !validCSRFToken(headerToken) ||
				subtle.ConstantTimeCompare([]byte(cookie.Value), []byte(headerToken)) != 1 {
				return NewPublicError(http.StatusForbidden, "CSRF_INVALID", nil)
			}
			return next(c)
		}
	})
	e.GET("/api/health/live", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, HealthResponse{Status: "ok"})
	})
	e.GET("/api/health/ready", func(c *echo.Context) error {
		if err := checker.Ready(c.Request().Context()); err != nil {
			return PublicError{status: http.StatusServiceUnavailable, code: "SERVICE_NOT_READY", cause: diagnostics.Failure(diagnostics.HealthReady, err)}
		}
		return c.JSON(http.StatusOK, HealthResponse{Status: "ok"})
	})
	e.GET("/api/auth/csrf", func(c *echo.Context) error {
		cookieName := security.Cookies.CSRFName(c.Request())
		if cookie, err := c.Cookie(cookieName); err == nil && validCSRFToken(cookie.Value) {
			return c.JSON(http.StatusOK, CSRFResponse{Token: cookie.Value})
		}
		tokenBytes := make([]byte, 32)
		if _, err := rand.Read(tokenBytes); err != nil {
			return diagnostics.Failure(diagnostics.CSRFGenerate, err)
		}
		token := base64.RawURLEncoding.EncodeToString(tokenBytes)
		c.SetCookie(&http.Cookie{
			Name:     cookieName,
			Value:    token,
			Path:     "/",
			Secure:   security.Cookies.Secure(c.Request()),
			SameSite: http.SameSiteStrictMode,
		})
		return c.JSON(http.StatusOK, CSRFResponse{Token: token})
	})
	return e
}

func routeForLog(template string) string {
	switch template {
	case "/api/health/live",
		"/api/health/ready",

		"/api/auth/csrf",
		"/api/auth/session",
		"/api/auth/sign-up",
		"/api/auth/login",
		"/api/auth/logout",
		"/api/auth/change-password",

		"/api/onboarding/prepare",
		"/api/onboarding/complete",

		"/api/accounts",
		"/api/accounts/:id",
		"/api/accounts/:id/reconciliations",
		"/api/accounts/management",
		"/api/accounts/:id/archive",
		"/api/accounts/:id/unarchive",
		"/api/accounts/:id/archived-metadata",

		"/api/categories",
		"/api/categories/management",
		"/api/categories/:id",
		"/api/categories/:id/archive",
		"/api/categories/:id/unarchive",
		"/api/categories/income",
		"/api/categories/expense",

		"/api/transactions/income",
		"/api/transactions/expense",
		"/api/transactions/transfer",
		"/api/transactions/recent",
		"/api/transactions/form-preferences",
		"/api/transactions",
		"/api/transactions/filter-options",
		"/api/transactions/:id",
		"/api/transactions/undo",
		"/api/transactions/:id/adjustment-reason":
		return template
	default:
		return "unmatched"
	}
}

func validCSRFToken(token string) bool {
	decoded, err := base64.RawURLEncoding.DecodeString(token)
	return err == nil && len(decoded) == 32
}

func unsafeMethod(method string) bool {
	return method == http.MethodPost || method == http.MethodPut || method == http.MethodPatch || method == http.MethodDelete
}
