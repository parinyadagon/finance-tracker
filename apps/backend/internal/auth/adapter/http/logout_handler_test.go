package authhttp_test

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

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type stubLogoutUseCase struct {
	result application.LogoutResult
	err    error
	calls  []application.LogoutCommand
}

func (s *stubLogoutUseCase) Logout(
	_ context.Context,
	command application.LogoutCommand,
) (application.LogoutResult, error) {
	s.calls = append(s.calls, command)
	return s.result, s.err
}

func TestLogoutHashesTokenClearsCookiesAndReturnsNoContent(t *testing.T) {
	useCase := &stubLogoutUseCase{result: application.LogoutResult{Revoked: true}}
	var logs bytes.Buffer
	server := newLogoutServer(useCase, webcookie.NewPolicy(false), &logs)
	request := newLogoutRequest(server)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_SESSION"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	if response.Code != http.StatusNoContent || response.Body.Len() != 0 || len(useCase.calls) != 1 {
		t.Fatalf("Logout status/body/calls = %d/%q/%d", response.Code, response.Body.String(), len(useCase.calls))
	}
	if useCase.calls[0].SessionTokenHash != application.HashSessionToken("VERY_SECRET_SESSION") ||
		useCase.calls[0].RequestID == "" {
		t.Fatalf("unexpected Logout command: %#v", useCase.calls[0])
	}
	assertExpiredCookies(t, response, false, "finance_session", "finance_csrf")
	if strings.Contains(logs.String(), "VERY_SECRET_SESSION") || !strings.Contains(logs.String(), `"route":"/api/auth/logout"`) {
		t.Fatalf("Logout was not logged safely: %s", logs.String())
	}
}

func TestLogoutMissingAndInvalidCookiesAreIdempotent(t *testing.T) {
	for _, test := range []struct {
		name          string
		cookie        *http.Cookie
		wantCalls     int
		useCaseResult application.LogoutResult
	}{
		{name: "missing"},
		{name: "invalid", cookie: &http.Cookie{Name: "finance_session", Value: "invalid"}, wantCalls: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			useCase := &stubLogoutUseCase{result: test.useCaseResult}
			server := newLogoutServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})
			request := newLogoutRequest(server)
			if test.cookie != nil {
				request.AddCookie(test.cookie)
			}
			response := httptest.NewRecorder()
			server.ServeHTTP(response, request)
			if response.Code != http.StatusNoContent || len(useCase.calls) != test.wantCalls {
				t.Fatalf("Logout status/calls = %d/%d", response.Code, len(useCase.calls))
			}
			assertExpiredCookies(t, response, false, "finance_session", "finance_csrf")
		})
	}
}

func TestLogoutDatabaseFailureDoesNotClearCookiesOrClaimSuccess(t *testing.T) {
	useCase := &stubLogoutUseCase{err: errors.New("postgres://app:VERY_SECRET@database/finance")}
	var logs bytes.Buffer
	server := newLogoutServer(useCase, webcookie.NewPolicy(false), &logs)
	request := newLogoutRequest(server)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	assertErrorResponse(t, response, http.StatusInternalServerError, "INTERNAL_ERROR")
	if len(response.Header().Values("Set-Cookie")) != 0 || strings.Contains(response.Body.String(), "VERY_SECRET") ||
		strings.Contains(logs.String(), "VERY_SECRET") {
		t.Fatal("Logout infrastructure failure cleared cookies or leaked details")
	}
}

func TestLogoutRequiresTrustedOriginAndCSRF(t *testing.T) {
	useCase := &stubLogoutUseCase{}
	server := newLogoutServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})
	request := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	request.Header.Set("Origin", "https://evil.example")
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	assertErrorResponse(t, response, http.StatusForbidden, "REQUEST_ORIGIN_INVALID")

	request = httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	response = httptest.NewRecorder()
	server.ServeHTTP(response, request)
	assertErrorResponse(t, response, http.StatusForbidden, "CSRF_INVALID")
	if len(useCase.calls) != 0 {
		t.Fatal("unsafe Logout request reached the use case")
	}
}

func newLogoutServer(
	useCase authhttp.LogoutUseCase,
	cookies webcookie.Policy,
	logs *bytes.Buffer,
) http.Handler {
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)),
		httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}},
	)
	authhttp.RegisterLogout(server, useCase, cookies)
	return server
}

func newLogoutRequest(server http.Handler) *http.Request {
	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		panic(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	return request
}
