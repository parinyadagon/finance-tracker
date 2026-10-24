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

type stubChangePasswordUseCase struct {
	err   error
	calls []application.ChangePasswordCommand
}

func (s *stubChangePasswordUseCase) ChangePassword(
	_ context.Context,
	command application.ChangePasswordCommand,
) error {
	s.calls = append(s.calls, command)
	return s.err
}

func TestChangePasswordReturnsNoContentAndExpiresAuthCookies(t *testing.T) {
	useCase := &stubChangePasswordUseCase{}
	var logs bytes.Buffer
	server := newChangePasswordServer(useCase, webcookie.NewPolicy(true), &logs)
	request := newChangePasswordRequest(server, `{"password":"VERY_SECRET_PASSWORD"}`)
	request.Header.Set("X-Forwarded-Proto", "https")
	request.AddCookie(&http.Cookie{Name: "__Host-finance_session", Value: "VERY_SECRET_SESSION"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	if response.Code != http.StatusNoContent || response.Body.Len() != 0 || len(useCase.calls) != 1 {
		t.Fatalf("Change Password status/body/calls = %d/%q/%d", response.Code, response.Body.String(), len(useCase.calls))
	}
	command := useCase.calls[0]
	if command.SessionTokenHash != application.HashSessionToken("VERY_SECRET_SESSION") ||
		command.Password != "VERY_SECRET_PASSWORD" || command.RequestID == "" {
		t.Fatalf("unexpected Change Password command: %#v", command)
	}
	assertExpiredCookies(t, response, true, "__Host-finance_session", "__Host-finance_csrf")
	if !strings.Contains(logs.String(), `"route":"/api/auth/change-password"`) ||
		strings.Contains(logs.String(), "VERY_SECRET") {
		t.Fatalf("Change Password was not logged safely: %s", logs.String())
	}
}

func TestChangePasswordExpiresCookiesForInvalidSession(t *testing.T) {
	useCase := &stubChangePasswordUseCase{err: application.ErrUnauthenticated}
	server := newChangePasswordServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})
	request := newChangePasswordRequest(server, `{"password":"password1234"}`)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "invalid-session"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	assertErrorResponse(t, response, http.StatusUnauthorized, "UNAUTHENTICATED")
	assertExpiredCookies(t, response, false, "finance_session", "finance_csrf")
}

func TestChangePasswordMapsPasswordValidationErrorWithoutClearingCookies(t *testing.T) {
	useCase := &stubChangePasswordUseCase{err: &application.ValidationError{
		FieldErrors: map[string][]string{"password": {"invalid"}},
	}}
	server := newChangePasswordServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})
	request := newChangePasswordRequest(server, `{"password":"short"}`)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	assertErrorResponse(t, response, http.StatusUnprocessableEntity, "VALIDATION_ERROR")
	var payload httpapi.ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if codes := payload.FieldErrors["password"]; len(codes) != 1 || codes[0] != "invalid" {
		t.Fatalf("password errors = %v; want [invalid]", codes)
	}
	if len(response.Header().Values("Set-Cookie")) != 0 {
		t.Fatal("validation failure cleared auth cookies")
	}
}

func TestChangePasswordRejectsMissingSessionBeforeUseCase(t *testing.T) {
	useCase := &stubChangePasswordUseCase{}
	server := newChangePasswordServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, newChangePasswordRequest(server, `{"password":"password1234"}`))

	assertErrorResponse(t, response, http.StatusUnauthorized, "UNAUTHENTICATED")
	if len(useCase.calls) != 0 || len(response.Header().Values("Set-Cookie")) != 0 {
		t.Fatalf("missing-session calls/cookies = %d/%v", len(useCase.calls), response.Header().Values("Set-Cookie"))
	}
}

func TestChangePasswordRejectsUnsafeAndInvalidRequestsBeforeUseCase(t *testing.T) {
	useCase := &stubChangePasswordUseCase{}
	server := newChangePasswordServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})

	unsafeRequest := newChangePasswordRequest(server, `{"password":"password1234"}`)
	unsafeRequest.Header.Set("Origin", "https://evil.example")
	unsafeRequest.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
	unsafeResponse := httptest.NewRecorder()
	server.ServeHTTP(unsafeResponse, unsafeRequest)
	assertErrorResponse(t, unsafeResponse, http.StatusForbidden, "REQUEST_ORIGIN_INVALID")

	missingCSRF := httptest.NewRequest(http.MethodPost, "/api/auth/change-password",
		strings.NewReader(`{"password":"password1234"}`))
	missingCSRF.Header.Set("Origin", "http://127.0.0.1:3000")
	missingCSRF.Header.Set("Sec-Fetch-Site", "same-origin")
	missingCSRF.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
	missingCSRFResponse := httptest.NewRecorder()
	server.ServeHTTP(missingCSRFResponse, missingCSRF)
	assertErrorResponse(t, missingCSRFResponse, http.StatusForbidden, "CSRF_INVALID")

	for _, body := range []string{
		`{"password":"password1234","extra":true}`,
		`{"password":"password1234"} {"password":"password5678"}`,
		`{"password":`,
	} {
		request := newChangePasswordRequest(server, body)
		request.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
		response := httptest.NewRecorder()
		server.ServeHTTP(response, request)
		assertErrorResponse(t, response, http.StatusBadRequest, "BAD_REQUEST")
	}
	request := newChangePasswordRequest(server,
		`{"password":"`+strings.Repeat("a", 16<<10)+`"}`)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	assertErrorResponse(t, response, http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE")
	if len(useCase.calls) != 0 {
		t.Fatalf("unsafe or invalid requests reached the use case: %#v", useCase.calls)
	}
}

func TestChangePasswordRejectsNonObjectJSONBeforeUseCase(t *testing.T) {
	for name, body := range map[string]string{
		"null":    `null`,
		"array":   `[]`,
		"string":  `"password1234"`,
		"number":  `123`,
		"boolean": `true`,
	} {
		t.Run(name, func(t *testing.T) {
			useCase := &stubChangePasswordUseCase{}
			server := newChangePasswordServer(useCase, webcookie.NewPolicy(false), &bytes.Buffer{})
			request := newChangePasswordRequest(server, body)
			request.AddCookie(&http.Cookie{Name: "finance_session", Value: "session-token"})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, request)

			assertErrorResponse(t, response, http.StatusBadRequest, "BAD_REQUEST")
			if len(useCase.calls) != 0 {
				t.Fatalf("non-object JSON reached the use case: %#v", useCase.calls)
			}
		})
	}
}

func TestChangePasswordInfrastructureFailureKeepsCookiesAndSecretsSafe(t *testing.T) {
	useCase := &stubChangePasswordUseCase{err: errors.New("postgres://app:VERY_SECRET@database/finance")}
	var logs bytes.Buffer
	server := newChangePasswordServer(useCase, webcookie.NewPolicy(false), &logs)
	request := newChangePasswordRequest(server, `{"password":"VERY_SECRET_PASSWORD"}`)
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_SESSION"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	assertErrorResponse(t, response, http.StatusInternalServerError, "INTERNAL_ERROR")
	if len(response.Header().Values("Set-Cookie")) != 0 || strings.Contains(response.Body.String(), "VERY_SECRET") ||
		strings.Contains(logs.String(), "VERY_SECRET") {
		t.Fatal("infrastructure failure cleared cookies or leaked secrets")
	}
}

func newChangePasswordServer(
	useCase authhttp.ChangePasswordUseCase,
	cookies webcookie.Policy,
	logs *bytes.Buffer,
) http.Handler {
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)),
		httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}},
	)
	authhttp.RegisterChangePassword(server, useCase, cookies)
	return server
}

func newChangePasswordRequest(server http.Handler, body string) *http.Request {
	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		panic(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/change-password", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	return request
}
