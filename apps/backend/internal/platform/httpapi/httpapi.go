package httpapi

import (
	"crypto/rand"
	"log/slog"
	"net/http"
	"time"

	"finance-tracker/apps/api/internal/platform/health"

	"github.com/labstack/echo/v5"
)

type HealthResponse struct {
	Status string `json:"status"`
}

type ErrorResponse struct {
	Code        string              `json:"code"`
	Message     string              `json:"message"`
	FieldErrors map[string][]string `json:"fieldErrors"`
	RequestID   string              `json:"requestId"`
}

func New(checker *health.Checker, logger *slog.Logger) *echo.Echo {
	e := echo.New()
	e.HTTPErrorHandler = func(c *echo.Context, err error) {
		response, _ := echo.UnwrapResponse(c.Response())
		if response != nil && response.Committed {
			return
		}
		status := echo.StatusCode(err)
		code := "INTERNAL_ERROR"
		switch status {
		case http.StatusNotFound:
			code = "NOT_FOUND"
		case http.StatusMethodNotAllowed:
			code = "METHOD_NOT_ALLOWED"
		case http.StatusServiceUnavailable:
			code = "SERVICE_NOT_READY"
		default:
			status = http.StatusInternalServerError
		}
		// Never serialize error strings from drivers, handlers or recovered panics.
		_ = c.JSON(status, ErrorResponse{
			Code: code, Message: http.StatusText(status),
			FieldErrors: map[string][]string{},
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
					err = echo.ErrInternalServerError
				}
				if err != nil {
					e.HTTPErrorHandler(c, err)
					err = nil
				}
				route := "unmatched"
				switch c.Request().URL.Path {
				case "/api/health/live", "/api/health/ready":
					route = c.Request().URL.Path
				}
				logger.Info("http_request", "requestId", requestID, "route", route,
					"status", response.Status, "durationMs", time.Since(start).Milliseconds())
			}()
			return next(c)
		}
	})
	e.GET("/api/health/live", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, HealthResponse{Status: "ok"})
	})
	e.GET("/api/health/ready", func(c *echo.Context) error {
		if err := checker.Ready(c.Request().Context()); err != nil {
			return echo.ErrServiceUnavailable
		}
		return c.JSON(http.StatusOK, HealthResponse{Status: "ok"})
	})
	return e
}
