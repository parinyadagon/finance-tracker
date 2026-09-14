package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/platform/health"

	"github.com/labstack/echo/v5"
)

type pingFunc func(context.Context) error

func (f pingFunc) PingContext(ctx context.Context) error { return f(ctx) }

type schemaFunc func(context.Context) error

func (f schemaFunc) CheckSchema(ctx context.Context) error { return f(ctx) }

func TestHealthAvailabilityAndRecovery(t *testing.T) {
	available := false
	pings := 0
	var logs bytes.Buffer
	server := New(health.New(pingFunc(func(context.Context) error {
		pings++
		if !available {
			return errors.New("postgres://app:VERY_SECRET@database/finance")
		}
		return nil
	}), schemaFunc(func(context.Context) error { return nil }), time.Second), slog.New(slog.NewJSONHandler(&logs, nil)))

	call := func(method, path string, want int) *httptest.ResponseRecorder {
		t.Helper()
		response := httptest.NewRecorder()
		request := httptest.NewRequest(method, path, nil)
		request.Header.Set("Authorization", "Bearer VERY_SECRET")
		request.Header.Set("Cookie", "session=VERY_SECRET")
		request.Header.Set("X-Request-ID", "VERY_SECRET")
		server.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("%s: got %d: %s", path, response.Code, response.Body.String())
		}
		if response.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("missing no-store")
		}
		if id := response.Header().Get("X-Request-ID"); id == "" || id == "VERY_SECRET" {
			t.Fatal("missing server-generated request ID")
		}
		return response
	}
	call("GET", "/api/health/live", 200)
	if pings != 0 {
		t.Fatal("liveness must not access PostgreSQL")
	}
	response := call("GET", "/api/health/ready?secret=VERY_SECRET", 503)
	var failure ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &failure); err != nil {
		t.Fatal(err)
	}
	if failure.Code != "SERVICE_NOT_READY" || failure.RequestID != response.Header().Get("X-Request-ID") ||
		failure.FieldErrors == nil {
		t.Fatal("invalid error envelope")
	}
	available = true
	response = call("GET", "/api/health/ready", 200)
	if strings.TrimSpace(response.Body.String()) != `{"status":"ok"}` {
		t.Fatal("unexpected health success payload")
	}
	available = false
	call("GET", "/api/health/ready", 503)
	call("GET", "/api/health/live", 200)
	call("GET", "/api/VERY_SECRET", 404)
	call("POST", "/api/health/live", 405)
	if strings.Contains(logs.String(), "VERY_SECRET") || strings.Contains(failure.Message, "VERY_SECRET") {
		t.Fatal("sensitive request or database details leaked")
	}
}

func TestPanicReturnsSanitizedEnvelope(t *testing.T) {
	var logs bytes.Buffer
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewJSONHandler(&logs, nil)))
	server.GET("/panic", func(*echo.Context) error { panic("VERY_SECRET") })
	response := httptest.NewRecorder()
	server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/panic", nil))
	if response.Code != 500 || strings.Contains(response.Body.String()+logs.String(), "VERY_SECRET") {
		t.Fatal("panic was not recovered safely")
	}
	var failure ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &failure); err != nil || failure.Code != "INTERNAL_ERROR" {
		t.Fatal("panic response is not the standard envelope")
	}
}
