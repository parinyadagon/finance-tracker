package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type pingFunc func(context.Context) error

func (f pingFunc) PingContext(ctx context.Context) error { return f(ctx) }

type schemaFunc func(context.Context) error

func (f schemaFunc) CheckSchema(ctx context.Context) error { return f(ctx) }

var developmentSecurity = SecurityOptions{
	Cookies:        webcookie.NewPolicy(false),
	TrustedOrigins: []string{"http://127.0.0.1:3000"},
}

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
	}), schemaFunc(func(context.Context) error { return nil }), time.Second), slog.New(slog.NewJSONHandler(&logs, nil)), developmentSecurity)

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

func TestMaintenanceAllowsOnlyHealthEndpoints(t *testing.T) {
	security := developmentSecurity
	security.Maintenance = true
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), security)

	for _, path := range []string{"/api/health/live", "/api/health/ready"} {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != http.StatusOK {
			t.Fatalf("%s status = %d; want 200", path, response.Code)
		}
	}

	response := httptest.NewRecorder()
	server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("maintenance status = %d; want 503", response.Code)
	}
	var failure ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &failure); err != nil || failure.Code != "SERVICE_MAINTENANCE" {
		t.Fatalf("maintenance response = %#v, %v", failure, err)
	}
}

func TestPanicReturnsSanitizedEnvelope(t *testing.T) {
	var logs bytes.Buffer
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewJSONHandler(&logs, nil)), developmentSecurity)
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

func TestCSRFBootstrapReturnsReusableBrowserToken(t *testing.T) {
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), developmentSecurity)

	response := httptest.NewRecorder()
	server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("got %d: %s", response.Code, response.Body.String())
	}
	var payload CSRFResponse
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	decoded, err := base64.RawURLEncoding.DecodeString(payload.Token)
	if err != nil || len(decoded) != 32 {
		t.Fatal("CSRF token must contain 32 random bytes")
	}
	cookies := response.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("got %d cookies", len(cookies))
	}
	cookie := cookies[0]
	if cookie.Name != "finance_csrf" || cookie.Value != payload.Token || cookie.HttpOnly || cookie.Secure ||
		cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/" || cookie.Domain != "" {
		t.Fatalf("unexpected development CSRF cookie: %#v", cookie)
	}

	reuseRequest := httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil)
	reuseRequest.AddCookie(cookie)
	reuseResponse := httptest.NewRecorder()
	server.ServeHTTP(reuseResponse, reuseRequest)
	var reused CSRFResponse
	if err := json.Unmarshal(reuseResponse.Body.Bytes(), &reused); err != nil {
		t.Fatal(err)
	}
	if reuseResponse.Code != http.StatusOK || reused.Token != payload.Token || len(reuseResponse.Result().Cookies()) != 0 {
		t.Fatal("a valid CSRF cookie was not reused")
	}
}

func TestCSRFBootstrapUsesHostCookieOverHTTPS(t *testing.T) {
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), SecurityOptions{
			Cookies:        webcookie.NewPolicy(true),
			TrustedOrigins: []string{"https://finance-tracker.parinx.dev"},
		})

	response := httptest.NewRecorder()
	server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	cookies := response.Result().Cookies()
	if response.Code != http.StatusOK || len(cookies) != 1 ||
		cookies[0].Name != "__Host-finance_csrf" || !cookies[0].Secure || cookies[0].Domain != "" {
		t.Fatalf("unexpected HTTPS CSRF cookie: %#v", cookies)
	}

	developmentServer := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), developmentSecurity)
	request := httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil)
	request.Header.Set("X-Forwarded-Proto", "https")
	developmentHTTPS := httptest.NewRecorder()
	developmentServer.ServeHTTP(developmentHTTPS, request)
	developmentCookies := developmentHTTPS.Result().Cookies()
	if len(developmentCookies) != 1 || developmentCookies[0].Name != "__Host-finance_csrf" || !developmentCookies[0].Secure {
		t.Fatalf("optional development HTTPS did not use a host cookie: %#v", developmentCookies)
	}
}

func TestUnsafeRequestRequiresCSRF(t *testing.T) {
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), developmentSecurity)
	server.POST("/api/test-unsafe", func(c *echo.Context) error { return c.NoContent(http.StatusNoContent) })

	request := httptest.NewRequest(http.MethodPost, "/api/test-unsafe", nil)
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("got %d: %s", response.Code, response.Body.String())
	}
	var failure ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &failure); err != nil ||
		failure.Code != "CSRF_INVALID" || failure.Message != http.StatusText(http.StatusForbidden) ||
		failure.RequestID == "" || failure.FieldErrors == nil {
		t.Fatalf("unexpected CSRF error envelope: %#v", failure)
	}
}

func TestKnownHTTPFailuresUseStableSafeCodes(t *testing.T) {
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), developmentSecurity)
	tests := []struct {
		path   string
		status int
		code   string
	}{
		{"/unauthenticated", http.StatusUnauthorized, "UNAUTHENTICATED"},
		{"/forbidden", http.StatusForbidden, "FORBIDDEN"},
		{"/invalid", http.StatusUnprocessableEntity, "VALIDATION_ERROR"},
		{"/limited", http.StatusTooManyRequests, "RATE_LIMITED"},
	}
	for _, tt := range tests {
		server.GET(tt.path, func(*echo.Context) error {
			return echo.NewHTTPError(tt.status, "VERY_SECRET")
		})
	}

	for _, tt := range tests {
		t.Run(tt.code, func(t *testing.T) {
			response := httptest.NewRecorder()
			server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, tt.path, nil))
			var failure ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &failure); err != nil {
				t.Fatal(err)
			}
			if response.Code != tt.status || failure.Code != tt.code ||
				failure.Message != http.StatusText(tt.status) || strings.Contains(response.Body.String(), "VERY_SECRET") {
				t.Fatalf("unexpected safe error response: status=%d payload=%#v", response.Code, failure)
			}
		})
	}
}

func TestUnsafeRequestAcceptsOnlySameOriginMatchingCSRF(t *testing.T) {
	server := New(health.New(pingFunc(func(context.Context) error { return nil }),
		schemaFunc(func(context.Context) error { return nil }), time.Second),
		slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)), developmentSecurity)
	server.POST("/api/test-unsafe", func(c *echo.Context) error { return c.NoContent(http.StatusNoContent) })

	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		t.Fatal(err)
	}
	cookie := bootstrap.Result().Cookies()[0]

	call := func(origin, fetchSite, headerToken string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "/api/test-unsafe", nil)
		request.AddCookie(cookie)
		if origin != "" {
			request.Header.Set("Origin", origin)
		}
		if fetchSite != "" {
			request.Header.Set("Sec-Fetch-Site", fetchSite)
		}
		if headerToken != "" {
			request.Header.Set("X-CSRF-Token", headerToken)
		}
		response := httptest.NewRecorder()
		server.ServeHTTP(response, request)
		return response
	}

	if response := call("http://127.0.0.1:3000", "same-origin", csrf.Token); response.Code != http.StatusNoContent {
		t.Fatalf("same-origin request was rejected: %d %s", response.Code, response.Body.String())
	}
	for name, response := range map[string]*httptest.ResponseRecorder{
		"missing origin":    call("", "same-origin", csrf.Token),
		"foreign origin":    call("https://attacker.example", "cross-site", csrf.Token),
		"same-site sibling": call("http://127.0.0.1:3000", "same-site", csrf.Token),
		"mismatched token":  call("http://127.0.0.1:3000", "same-origin", csrf.Token+"x"),
	} {
		t.Run(name, func(t *testing.T) {
			if response.Code != http.StatusForbidden || strings.Contains(response.Body.String(), "attacker.example") {
				t.Fatalf("unsafe request was not rejected safely: %d %s", response.Code, response.Body.String())
			}
		})
	}
}

func TestRouteLoggingPreservesKnownTemplatesAndFallback(t *testing.T) {
	for _, test := range []struct {
		name, path, route string
		status            int
	}{
		{"health", "/api/health/live", "/api/health/live", http.StatusOK},
		{"account template", "/api/accounts/SECRET_ACCOUNT", "/api/accounts/:id", http.StatusNoContent},
		{"transaction list", "/api/transactions", "/api/transactions", http.StatusNoContent},
		{"unregistered path", "/api/SECRET_UNKNOWN", "unmatched", http.StatusNotFound},
		{"unallowlisted registered route", "/private/SECRET_PRIVATE", "unmatched", http.StatusNoContent},
	} {
		t.Run(test.name, func(t *testing.T) {
			var logs bytes.Buffer
			server := New(health.New(nil, nil, time.Second), slog.New(slog.NewJSONHandler(&logs, nil)), developmentSecurity)
			for _, route := range []string{"/api/accounts/:id", "/api/transactions", "/private/:id"} {
				server.GET(route, func(c *echo.Context) error { return c.NoContent(http.StatusNoContent) })
			}
			request := httptest.NewRequest(http.MethodGet, test.path+"?token=SECRET_QUERY", nil)
			request.Header.Set("Authorization", "Bearer SECRET_AUTHORIZATION")
			request.Header.Set("Cookie", "finance_session=SECRET_COOKIE")
			request.Header.Set("X-Request-ID", "SECRET_CLIENT_REQUEST_ID")
			response := httptest.NewRecorder()
			server.ServeHTTP(response, request)
			var event map[string]any
			if err := json.Unmarshal(logs.Bytes(), &event); err != nil {
				t.Fatalf("want exactly one JSON request log: %v", err)
			}
			requestID := response.Header().Get("X-Request-ID")
			duration, hasDuration := event["durationMs"].(float64)
			if response.Code != test.status || len(event) != 7 || event["msg"] != "http_request" || event["level"] != "INFO" || event["time"] == nil ||
				event["route"] != test.route || event["status"] != float64(test.status) || event["requestId"] != requestID ||
				requestID == "" || requestID == request.Header.Get("X-Request-ID") || !hasDuration || duration < 0 {
				t.Fatalf("route logging changed: response=%d log=%#v", response.Code, event)
			}
			if strings.Contains(logs.String(), "SECRET_") {
				t.Fatal("private request data leaked into log")
			}
		})
	}
}
