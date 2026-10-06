package authhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type stubLoginUseCase struct {
	result application.LoginResult
	err    error
	calls  []application.LoginCommand
}

func (s *stubLoginUseCase) Login(
	_ context.Context,
	command application.LoginCommand,
) (application.LoginResult, error) {
	s.calls = append(s.calls, command)
	return s.result, s.err
}

func TestLoginReturnsIdentityAndSetsSessionCookieAfterSuccess(t *testing.T) {
	useCase := &stubLoginUseCase{result: application.LoginResult{
		UserID: "user-1", Username: "alice", Email: "Alice@example.com", SessionToken: "VERY_SECRET_SESSION", ExpiresAt: time.Now().Add(48 * time.Hour).In(time.FixedZone("database", 7*60*60)),
	}}
	var logs bytes.Buffer
	server := newLoginServer(useCase, webcookie.NewPolicy(true), true, &logs)
	request := newLoginRequest(server, `{"identifier":"Alice@example.com","password":"VERY_SECRET_PASSWORD"}`)
	request.RemoteAddr = "198.51.100.1:54321"
	request.Header.Set("X-Forwarded-For", "203.0.113.20")
	request.Header.Set("X-Forwarded-Proto", "https")
	request.AddCookie(&http.Cookie{Name: "__Host-finance_session", Value: "OLD_SECRET_SESSION"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("got %d: %s", response.Code, response.Body.String())
	}
	var payload authhttp.LoginResponse
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Username != "alice" || payload.Email != "Alice@example.com" ||
		strings.Contains(response.Body.String(), "VERY_SECRET") || strings.Contains(response.Body.String(), "expires") {
		t.Fatalf("unexpected Login response: %#v", payload)
	}
	if len(useCase.calls) != 1 {
		t.Fatalf("Login calls = %d; want 1", len(useCase.calls))
	}
	command := useCase.calls[0]
	if command.Identifier != "Alice@example.com" || command.Password != "VERY_SECRET_PASSWORD" ||
		command.ClientIP != "203.0.113.20" || command.PreviousSessionToken != "OLD_SECRET_SESSION" || command.RequestID == "" {
		t.Fatalf("unexpected Login command: %#v", command)
	}
	cookies := response.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("got %d cookies; want session cookie", len(cookies))
	}
	cookie := cookies[0]
	if cookie.Name != "__Host-finance_session" || cookie.Value != "VERY_SECRET_SESSION" || !cookie.HttpOnly || !cookie.Secure ||
		cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/" || cookie.Domain != "" ||
		cookie.MaxAge < 48*60*60-2 || cookie.MaxAge > 48*60*60 || !cookie.Expires.Equal(useCase.result.ExpiresAt.UTC().Truncate(time.Second)) {
		t.Fatalf("unexpected session cookie: %#v", cookie)
	}
	if !strings.Contains(logs.String(), `"route":"/api/auth/login"`) || strings.Contains(logs.String(), "VERY_SECRET") {
		t.Fatalf("Login route was not logged safely: %s", logs.String())
	}
}

func TestLoginMapsGenericFailureAndRateLimitWithoutCookies(t *testing.T) {
	tests := []struct {
		name       string
		err        error
		wantStatus int
		wantCode   string
		wantRetry  string
	}{
		{name: "invalid credentials", err: &application.LoginFailureError{}, wantStatus: http.StatusUnauthorized, wantCode: "UNAUTHENTICATED"},
		{name: "rate limited", err: &application.LoginRateLimitedError{RetryAfter: 1500 * time.Millisecond}, wantStatus: http.StatusTooManyRequests, wantCode: "RATE_LIMITED", wantRetry: "2"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			useCase := &stubLoginUseCase{err: test.err}
			response := performLogin(newLoginServer(useCase, webcookie.NewPolicy(false), false, &bytes.Buffer{}),
				`{"identifier":"missing","password":"wrong"}`)
			assertErrorResponse(t, response, test.wantStatus, test.wantCode)
			if response.Header().Get("Retry-After") != test.wantRetry || len(response.Header().Values("Set-Cookie")) != 0 {
				t.Fatalf("unexpected failure headers: %#v", response.Header())
			}
		})
	}
}

func TestLoginRejectsUnsafeOriginAndInvalidBodiesBeforeUseCase(t *testing.T) {
	useCase := &stubLoginUseCase{}
	server := newLoginServer(useCase, webcookie.NewPolicy(false), false, &bytes.Buffer{})

	unsafeRequest := newLoginRequest(server, `{"identifier":"alice","password":"password"}`)
	unsafeRequest.Header.Set("Origin", "https://evil.example")
	unsafeResponse := httptest.NewRecorder()
	server.ServeHTTP(unsafeResponse, unsafeRequest)
	assertErrorResponse(t, unsafeResponse, http.StatusForbidden, "REQUEST_ORIGIN_INVALID")

	missingCSRF := httptest.NewRequest(http.MethodPost, "/api/auth/login",
		strings.NewReader(`{"identifier":"alice","password":"password"}`))
	missingCSRF.RemoteAddr = "203.0.113.10:54321"
	missingCSRF.Header.Set("Origin", "http://127.0.0.1:3000")
	missingCSRF.Header.Set("Sec-Fetch-Site", "same-origin")
	missingCSRFResponse := httptest.NewRecorder()
	server.ServeHTTP(missingCSRFResponse, missingCSRF)
	assertErrorResponse(t, missingCSRFResponse, http.StatusForbidden, "CSRF_INVALID")

	for _, body := range []string{
		`{"identifier":"alice","password":"password","extra":true}`,
		`{"identifier":"alice","password":"password"} {"identifier":"bob","password":"password"}`,
		`{"identifier":`,
	} {
		response := performLogin(server, body)
		assertErrorResponse(t, response, http.StatusBadRequest, "BAD_REQUEST")
	}
	response := performLogin(server, `{"identifier":"`+strings.Repeat("a", 16<<10)+`","password":"password"}`)
	assertErrorResponse(t, response, http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE")
	if len(useCase.calls) != 0 {
		t.Fatalf("invalid Login requests reached the use case: %#v", useCase.calls)
	}
}

func newLoginServer(
	useCase authhttp.LoginUseCase,
	cookies webcookie.Policy,
	trustForwardedClientIP bool,
	logs *bytes.Buffer,
) http.Handler {
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)),
		httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}},
	)
	authhttp.RegisterLogin(server, useCase, cookies, trustForwardedClientIP)
	return server
}

func performLogin(server http.Handler, body string) *httptest.ResponseRecorder {
	response := httptest.NewRecorder()
	server.ServeHTTP(response, newLoginRequest(server, body))
	return response
}

func newLoginRequest(server http.Handler, body string) *http.Request {
	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		panic(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/login", strings.NewReader(body))
	request.RemoteAddr = "203.0.113.10:54321"
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	return request
}
