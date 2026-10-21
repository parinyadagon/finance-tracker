package authhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type available struct{}

func (available) PingContext(context.Context) error { return nil }
func (available) CheckSchema(context.Context) error { return nil }

type lookupFunc func(context.Context, string) (application.CurrentSession, error)

func (f lookupFunc) Lookup(ctx context.Context, rawToken string) (application.CurrentSession, error) {
	return f(ctx, rawToken)
}

func TestCurrentSessionReturnsOnlyDisplayIdentity(t *testing.T) {
	var logs bytes.Buffer
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(&logs, nil)),
		httpapi.SecurityOptions{TrustedOrigins: []string{"http://127.0.0.1:3000"}},
	)
	authhttp.RegisterCurrentSession(server, lookupFunc(func(_ context.Context, rawToken string) (application.CurrentSession, error) {
		if rawToken != "VERY_SECRET_SESSION" {
			t.Fatalf("unexpected raw token: %q", rawToken)
		}
		return application.CurrentSession{UserID: "internal-owner-id", Username: "alice", Email: "Alice@example.com"}, nil
	}), webcookie.NewPolicy(false))

	request := httptest.NewRequest(http.MethodGet, "/api/auth/session", nil)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_SESSION"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("got %d: %s", response.Code, response.Body.String())
	}
	var payload map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if len(payload) != 2 || payload["username"] != "alice" || payload["email"] != "Alice@example.com" {
		t.Fatalf("unexpected session response: %#v", payload)
	}
	if response.Header().Values("Set-Cookie") != nil || bytes.Contains(logs.Bytes(), []byte("VERY_SECRET_SESSION")) {
		t.Fatal("successful lookup changed cookies or logged the raw token")
	}
}

func TestCurrentSessionRejectsMissingCookieWithoutClearingCookies(t *testing.T) {
	called := false
	server, _ := newSessionServer(t, lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
		called = true
		return application.CurrentSession{}, nil
	}), webcookie.NewPolicy(false))

	response := httptest.NewRecorder()
	server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/auth/session", nil))
	assertErrorResponse(t, response, http.StatusUnauthorized, "UNAUTHENTICATED")
	if called || len(response.Header().Values("Set-Cookie")) != 0 {
		t.Fatal("missing cookie called the use case or cleared cookies")
	}
}

func TestCurrentSessionInvalidCookieClearsSessionAndCSRF(t *testing.T) {
	server, logs := newSessionServer(t, lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
		return application.CurrentSession{}, application.ErrUnauthenticated
	}), webcookie.NewPolicy(false))

	request := httptest.NewRequest(http.MethodGet, "/api/auth/session", nil)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_INVALID_SESSION"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	assertErrorResponse(t, response, http.StatusUnauthorized, "UNAUTHENTICATED")
	assertExpiredCookies(t, response, false, "finance_session", "finance_csrf")
	if bytes.Contains(response.Body.Bytes(), []byte("VERY_SECRET_INVALID_SESSION")) ||
		bytes.Contains(logs.Bytes(), []byte("VERY_SECRET_INVALID_SESSION")) {
		t.Fatal("invalid session token leaked")
	}
}

func TestCurrentSessionInvalidSecureCookieUsesHostPolicy(t *testing.T) {
	server, _ := newSessionServer(t, lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
		return application.CurrentSession{}, application.ErrUnauthenticated
	}), webcookie.NewPolicy(true))

	request := httptest.NewRequest(http.MethodGet, "/api/auth/session", nil)
	request.AddCookie(&http.Cookie{Name: "__Host-finance_session", Value: "invalid"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	assertErrorResponse(t, response, http.StatusUnauthorized, "UNAUTHENTICATED")
	assertExpiredCookies(t, response, true, "__Host-finance_session", "__Host-finance_csrf")
}

func TestCurrentSessionInfrastructureFailureDoesNotClearCookies(t *testing.T) {
	server, logs := newSessionServer(t, lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
		return application.CurrentSession{}, errors.New("postgres://app:VERY_SECRET@database/finance")
	}), webcookie.NewPolicy(false))

	request := httptest.NewRequest(http.MethodGet, "/api/auth/session", nil)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	assertErrorResponse(t, response, http.StatusInternalServerError, "INTERNAL_ERROR")
	if len(response.Header().Values("Set-Cookie")) != 0 || bytes.Contains(response.Body.Bytes(), []byte("VERY_SECRET")) ||
		bytes.Contains(logs.Bytes(), []byte("VERY_SECRET")) {
		t.Fatal("infrastructure failure cleared cookies or leaked its cause")
	}
}

func newSessionServer(t *testing.T, lookup authhttp.CurrentSessionLookup, cookies webcookie.Policy) (http.Handler, *bytes.Buffer) {
	t.Helper()
	logs := &bytes.Buffer{}
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)),
		httpapi.SecurityOptions{TrustedOrigins: []string{"http://127.0.0.1:3000"}},
	)
	authhttp.RegisterCurrentSession(server, lookup, cookies)
	return server, logs
}

func assertErrorResponse(t *testing.T, response *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	var payload httpapi.ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if response.Code != status || payload.Code != code || payload.Message != http.StatusText(status) ||
		payload.RequestID == "" || payload.FieldErrors == nil {
		t.Fatalf("unexpected error response: status=%d payload=%#v", response.Code, payload)
	}
}

func assertExpiredCookies(t *testing.T, response *httptest.ResponseRecorder, secure bool, names ...string) {
	t.Helper()
	cookies := response.Result().Cookies()
	if len(cookies) != len(names) {
		t.Fatalf("got %d cookies; want %d", len(cookies), len(names))
	}
	for index, name := range names {
		cookie := cookies[index]
		wantHTTPOnly := index == 0
		if cookie.Name != name || cookie.Value != "" || cookie.Path != "/" || cookie.Domain != "" ||
			cookie.Secure != secure || cookie.HttpOnly != wantHTTPOnly || cookie.SameSite != http.SameSiteStrictMode ||
			cookie.MaxAge >= 0 || !cookie.Expires.Before(time.Now()) {
			t.Fatalf("unexpected expired cookie: %#v", cookie)
		}
	}
}
