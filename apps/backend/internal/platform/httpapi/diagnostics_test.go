package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/health"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/labstack/echo/v5"
)

type diagnosticLogSink chan []byte

func (s diagnosticLogSink) Write(p []byte) (int, error) {
	s <- append([]byte(nil), p...)
	return len(p), nil
}
func (s diagnosticLogSink) next(t *testing.T) map[string]any {
	t.Helper()
	select {
	case line := <-s:
		if strings.Contains(string(line), "SECRET") {
			t.Fatal("secret leaked into request log")
		}
		var record map[string]any
		if err := json.Unmarshal(line, &record); err != nil {
			t.Fatal(err)
		}
		return record
	case <-time.After(3 * time.Second):
		t.Fatal("request log missing")
		return nil
	}
}

func TestFIX06HTTPDiagnosticsOverTCP(t *testing.T) {
	for _, test := range []struct {
		name, operation, category, code string
		status                          int
		handler                         echo.HandlerFunc
		ping                            error
	}{
		{name: "raw driver", operation: "http.request", category: "database", code: "INTERNAL_ERROR", status: 500, handler: func(*echo.Context) error {
			return &pgconn.PgError{Code: "XX000", Message: "CREDENTIAL_SECRET", Detail: "TOKEN_SECRET", Where: "QUERY_SECRET", Hint: "HINT_SECRET"}
		}},
		{name: "wrapped canceled", operation: "auth.current_session_query", category: "canceled", code: "INTERNAL_ERROR", status: 500, handler: func(*echo.Context) error {
			return diagnostics.Failure(diagnostics.AuthCurrentSessionQuery, context.Canceled)
		}},
		{name: "wrapped timeout", operation: "auth.login_account_lookup", category: "timeout", code: "INTERNAL_ERROR", status: 500, handler: func(*echo.Context) error {
			return diagnostics.Failure(diagnostics.AuthLoginAccountLookup, context.DeadlineExceeded)
		}},
		{name: "unexpected public status", operation: "http.request", category: "internal", code: "INTERNAL_ERROR", status: 500, handler: func(*echo.Context) error { return echo.NewHTTPError(418, "STATUS_SECRET") }},
		{name: "panic", operation: "http.panic", category: "panic", code: "INTERNAL_ERROR", status: 500, handler: func(*echo.Context) error { panic("PANIC_SECRET") }},
		{name: "committed failure", operation: "auth.logout_commit", category: "database", status: 202, handler: func(c *echo.Context) error {
			if err := c.String(202, "accepted"); err != nil {
				return err
			}
			return diagnostics.Failure(diagnostics.AuthLogoutCommit, errors.New("COMMIT_SECRET"))
		}},
		{name: "committed panic", operation: "http.panic", category: "panic", status: 202, handler: func(c *echo.Context) error {
			if err := c.String(202, "accepted"); err != nil {
				return err
			}
			panic("PANIC_SECRET")
		}},
		{name: "ready connection", operation: "health.ping", category: "database_connection", code: "SERVICE_NOT_READY", status: 503, ping: &pgconn.PgError{Code: "08006", Detail: "DSN_SECRET"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			logs := make(diagnosticLogSink, 4)
			e := New(health.New(pingFunc(func(context.Context) error { return test.ping }), schemaFunc(func(context.Context) error { return nil }), time.Second), slog.New(slog.NewJSONHandler(logs, nil)), SecurityOptions{})
			path := "/api/auth/session"
			if test.ping != nil {
				path = "/api/health/ready"
			} else {
				e.GET(path, test.handler)
			}
			server := httptest.NewServer(e)
			defer server.Close()
			request, _ := http.NewRequest(http.MethodGet, server.URL+path+"?token=URL_SECRET", nil)
			request.Header.Set("X-Request-ID", "UNTRUSTED_SECRET")
			request.Header.Set("Authorization", "HEADER_SECRET")
			response, err := server.Client().Do(request)
			if err != nil {
				t.Fatal(err)
			}
			defer response.Body.Close()
			body, err := io.ReadAll(response.Body)
			if err != nil {
				t.Fatal(err)
			}
			if response.StatusCode != test.status || strings.Contains(string(body), "SECRET") {
				t.Fatal("public status or sanitization changed")
			}
			log := logs.next(t)
			if log["requestId"] != response.Header.Get("X-Request-ID") || log["status"] != float64(test.status) || log["route"] != path {
				t.Fatal("log correlation changed")
			}
			diagnostic := log["diagnostic"].(map[string]any)
			if diagnostic["operation"] != test.operation || diagnostic["category"] != test.category || len(diagnostic) != 2 {
				t.Fatalf("diagnostic = %v", diagnostic)
			}
			if test.code != "" {
				var envelope ErrorResponse
				if err := json.Unmarshal(body, &envelope); err != nil {
					t.Fatal(err)
				}
				if envelope.Code != test.code || envelope.RequestID != log["requestId"] || envelope.Message != http.StatusText(test.status) || len(envelope.FieldErrors) != 0 {
					t.Fatal("error envelope changed")
				}
			} else if string(body) != "accepted" {
				t.Fatal("committed response was rewritten")
			}
			select {
			case <-logs:
				t.Fatal("more than one request log")
			default:
			}
		})
	}
}

func TestFIX06SuccessfulRouteAllowlistOverTCP(t *testing.T) {
	routes := []string{"/api/health/live", "/api/health/ready", "/api/auth/csrf", "/api/auth/session", "/api/auth/sign-up", "/api/auth/login", "/api/auth/logout", "/api/auth/change-password", "/api/onboarding/prepare", "/api/onboarding/complete", "/api/accounts", "/api/accounts/:id", "/api/transactions/income", "/api/categories/income", "/api/transactions/expense", "/api/categories/expense", "/api/transactions/recent", "/api/transactions/form-preferences", "/api/transactions", "/api/transactions/filter-options", "/api/transactions/:id", "/api/transactions/undo", "/registered-SECRET"}
	logs := make(diagnosticLogSink, 4)
	e := New(health.New(pingFunc(func(context.Context) error { return nil }), schemaFunc(func(context.Context) error { return nil }), time.Second), slog.New(slog.NewJSONHandler(logs, nil)), SecurityOptions{})
	for _, route := range routes {
		if route != "/api/health/live" && route != "/api/health/ready" && route != "/api/auth/csrf" {
			e.GET(route, func(c *echo.Context) error { return c.NoContent(204) })
		}
	}
	server := httptest.NewServer(e)
	defer server.Close()
	for _, route := range append(routes, "/missing-SECRET") {
		t.Run(route, func(t *testing.T) {
			response, err := server.Client().Get(server.URL + strings.ReplaceAll(route, ":id", "IDENTIFIER_SECRET") + "?note=FINANCE_SECRET")
			if err != nil {
				t.Fatal(err)
			}
			_, _ = io.Copy(io.Discard, response.Body)
			response.Body.Close()
			record := logs.next(t)
			want := route
			if strings.Contains(route, "SECRET") {
				want = "unmatched"
			}
			if record["route"] != want || record["status"] != float64(response.StatusCode) || record["requestId"] != response.Header.Get("X-Request-ID") || record["durationMs"].(float64) < 0 || len(record) != 7 || record["msg"] != "http_request" || record["level"] != "INFO" {
				t.Fatal("successful/public log contract changed")
			}
		})
	}
}
