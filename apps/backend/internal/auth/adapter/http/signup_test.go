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

type stubSignUpUseCase struct {
	enabled bool
	result  application.SignUpResult
	err     error
	calls   []application.SignUpCommand
}

func (s *stubSignUpUseCase) Availability() bool { return s.enabled }

func (s *stubSignUpUseCase) SignUp(_ context.Context, command application.SignUpCommand) (application.SignUpResult, error) {
	s.calls = append(s.calls, command)
	return s.result, s.err
}

func TestSignUpAvailabilityReflectsConfiguredToggle(t *testing.T) {
	for _, enabled := range []bool{true, false} {
		t.Run(map[bool]string{true: "enabled", false: "disabled"}[enabled], func(t *testing.T) {
			server := httpapi.New(
				health.New(available{}, available{}, time.Second),
				slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)),
				httpapi.SecurityOptions{TrustedOrigins: []string{"http://127.0.0.1:3000"}},
			)
			useCase := &stubSignUpUseCase{enabled: enabled}
			authhttp.RegisterSignUp(server, useCase, nil, webcookie.NewPolicy(false), false)

			response := httptest.NewRecorder()
			server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/auth/sign-up", nil))
			if response.Code != http.StatusOK {
				t.Fatalf("got %d: %s", response.Code, response.Body.String())
			}
			var payload authhttp.SignUpAvailabilityResponse
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if payload.Enabled != enabled || len(useCase.calls) != 0 {
				t.Fatalf("availability/calls = %v/%v; want %v/no calls", payload.Enabled, useCase.calls, enabled)
			}
		})
	}
}

func TestSignUpCreatesSessionCookieAfterSuccessfulCommit(t *testing.T) {
	var logs bytes.Buffer
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(&logs, nil)),
		httpapi.SecurityOptions{
			Cookies:        webcookie.NewPolicy(false),
			TrustedOrigins: []string{"http://127.0.0.1:3000"},
		},
	)
	useCase := &stubSignUpUseCase{enabled: true, result: application.SignUpResult{
		UserID: "user-1", Username: "alice", Email: "Alice@example.com", SessionToken: "VERY_SECRET_SESSION",
	}}
	authhttp.RegisterSignUp(server, useCase, nil, webcookie.NewPolicy(false), false)

	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/sign-up",
		strings.NewReader(`{"username":"Alice","email":"Alice@example.com","password":"password1234"}`))
	request.RemoteAddr = "203.0.113.10:54321"
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)

	if response.Code != http.StatusCreated {
		t.Fatalf("got %d: %s", response.Code, response.Body.String())
	}
	var payload authhttp.SignUpResponse
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Username != "alice" || payload.Email != "Alice@example.com" ||
		strings.Contains(response.Body.String(), "VERY_SECRET_SESSION") {
		t.Fatalf("unexpected Sign Up response: %#v", payload)
	}
	if len(useCase.calls) != 1 {
		t.Fatalf("SignUp calls = %d; want 1", len(useCase.calls))
	}
	command := useCase.calls[0]
	if command.Username != "Alice" || command.Email != "Alice@example.com" || command.Password != "password1234" ||
		command.ClientIP != "203.0.113.10" || command.RequestID == "" {
		t.Fatalf("unexpected Sign Up command: %#v", command)
	}
	cookies := response.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("got %d cookies; want session cookie", len(cookies))
	}
	cookie := cookies[0]
	if cookie.Name != "finance_session" || cookie.Value != "VERY_SECRET_SESSION" || !cookie.HttpOnly || cookie.Secure ||
		cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/" || cookie.Domain != "" ||
		cookie.MaxAge != 30*24*60*60 || time.Until(cookie.Expires) < 29*24*time.Hour {
		t.Fatalf("unexpected session cookie: %#v", cookie)
	}
	if strings.Contains(logs.String(), "VERY_SECRET_SESSION") || strings.Contains(logs.String(), "password1234") {
		t.Fatal("Sign Up secrets leaked into logs")
	}
}
