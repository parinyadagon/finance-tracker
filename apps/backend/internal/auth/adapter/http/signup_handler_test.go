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
		UserID: "user-1", Username: "alice", Email: "Alice@example.com", SessionToken: "VERY_SECRET_SESSION", ExpiresAt: time.Now().Add(48 * time.Hour).In(time.FixedZone("database", 7*60*60)),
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
		strings.Contains(response.Body.String(), "VERY_SECRET_SESSION") || strings.Contains(response.Body.String(), "expires") {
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
		cookie.MaxAge < 48*60*60-2 || cookie.MaxAge > 48*60*60 || !cookie.Expires.Equal(useCase.result.ExpiresAt.UTC().Truncate(time.Second)) {
		t.Fatalf("unexpected session cookie: %#v", cookie)
	}
	if strings.Contains(logs.String(), "VERY_SECRET_SESSION") || strings.Contains(logs.String(), "password1234") {
		t.Fatal("Sign Up secrets leaked into logs")
	}
}

func TestSignUpRejectsDisabledAndAuthenticatedRequests(t *testing.T) {
	t.Run("disabled", func(t *testing.T) {
		useCase := &stubSignUpUseCase{enabled: false}
		server := newSignUpServer(useCase, nil, webcookie.NewPolicy(false), false)
		response := performSignUp(server, `{"username":"alice","email":"alice@example.com","password":"password1234"}`, nil)
		assertErrorResponse(t, response, http.StatusForbidden, "SIGNUP_DISABLED")
		if len(useCase.calls) != 0 {
			t.Fatal("disabled Sign Up reached the use case")
		}
	})

	t.Run("already authenticated", func(t *testing.T) {
		useCase := &stubSignUpUseCase{enabled: true}
		lookup := lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
			return application.CurrentSession{Username: "existing"}, nil
		})
		server := newSignUpServer(useCase, lookup, webcookie.NewPolicy(false), false)
		response := performSignUp(server, `{"username":"alice","email":"alice@example.com","password":"password1234"}`,
			&http.Cookie{Name: "finance_session", Value: "existing-session"})
		assertErrorResponse(t, response, http.StatusConflict, "ALREADY_AUTHENTICATED")
		if len(useCase.calls) != 0 || len(response.Header().Values("Set-Cookie")) != 0 {
			t.Fatal("authenticated Sign Up called use case or changed cookies")
		}
	})
}

func TestSignUpMapsValidationAndRateLimitErrors(t *testing.T) {
	t.Run("validation", func(t *testing.T) {
		useCase := &stubSignUpUseCase{enabled: true, err: &application.ValidationError{
			FieldErrors: map[string][]string{"username": {"duplicate"}},
		}}
		response := performSignUp(newSignUpServer(useCase, nil, webcookie.NewPolicy(false), false),
			`{"username":"alice","email":"alice@example.com","password":"password1234"}`, nil)
		assertErrorResponse(t, response, http.StatusUnprocessableEntity, "VALIDATION_ERROR")
		var payload httpapi.ErrorResponse
		if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
			t.Fatal(err)
		}
		if len(payload.FieldErrors) != 1 || payload.FieldErrors["username"][0] != "duplicate" {
			t.Fatalf("unexpected field errors: %#v", payload.FieldErrors)
		}
	})

	t.Run("rate limited", func(t *testing.T) {
		useCase := &stubSignUpUseCase{enabled: true, err: &application.SignUpRateLimitedError{RetryAfter: 1500 * time.Millisecond}}
		response := performSignUp(newSignUpServer(useCase, nil, webcookie.NewPolicy(false), false),
			`{"username":"alice","email":"alice@example.com","password":"password1234"}`, nil)
		assertErrorResponse(t, response, http.StatusTooManyRequests, "RATE_LIMITED")
		if response.Header().Get("Retry-After") != "2" || len(response.Header().Values("Set-Cookie")) != 0 {
			t.Fatalf("unexpected limited response headers: %#v", response.Header())
		}
	})
}

func TestSignUpRejectsUnknownFieldsAndUsesTrustedForwardedIP(t *testing.T) {
	useCase := &stubSignUpUseCase{enabled: true, result: application.SignUpResult{
		Username: "alice", Email: "alice@example.com", SessionToken: "token", ExpiresAt: time.Now().Add(48 * time.Hour),
	}}
	server := newSignUpServer(useCase, lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
		return application.CurrentSession{}, application.ErrUnauthenticated
	}), webcookie.NewPolicy(true), true)

	bad := performSignUp(server,
		`{"username":"alice","email":"alice@example.com","password":"password1234","confirmPassword":"password1234"}`, nil)
	assertErrorResponse(t, bad, http.StatusBadRequest, "BAD_REQUEST")
	if len(useCase.calls) != 0 {
		t.Fatal("unknown request fields reached the use case")
	}

	good := newSignUpRequest(server, `{"username":"alice","email":"alice@example.com","password":"password1234"}`)
	good.RemoteAddr = "198.51.100.1:54321"
	good.Header.Set("X-Forwarded-For", "203.0.113.20")
	good.AddCookie(&http.Cookie{Name: "__Host-finance_session", Value: "expired"})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, good)
	if response.Code != http.StatusCreated || len(useCase.calls) != 1 || useCase.calls[0].ClientIP != "203.0.113.20" {
		t.Fatalf("forwarded Sign Up failed: %d %#v", response.Code, useCase.calls)
	}
	cookie := response.Result().Cookies()[0]
	if cookie.Name != "__Host-finance_session" || !cookie.Secure {
		t.Fatalf("unexpected secure cookie: %#v", cookie)
	}
}

func TestSignUpRejectsOversizedAndMalformedBodiesBeforeUseCase(t *testing.T) {
	useCase := &stubSignUpUseCase{enabled: true}
	server := newSignUpServer(useCase, nil, webcookie.NewPolicy(false), false)

	tooLarge := performSignUp(server, `{"username":"`+strings.Repeat("a", 16<<10)+`"}`, nil)
	assertErrorResponse(t, tooLarge, http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE")
	if len(useCase.calls) != 0 {
		t.Fatal("oversized request reached the Sign Up use case")
	}

	malformed := performSignUp(server, `{"username":`, nil)
	assertErrorResponse(t, malformed, http.StatusBadRequest, "BAD_REQUEST")
	if len(useCase.calls) != 0 {
		t.Fatal("malformed request reached the Sign Up use case")
	}
}

func newSignUpServer(
	useCase authhttp.SignUpUseCase,
	lookup authhttp.CurrentSessionLookup,
	cookies webcookie.Policy,
	trustForwardedClientIP bool,
) http.Handler {
	server := httpapi.New(
		health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)),
		httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}},
	)
	authhttp.RegisterSignUp(server, useCase, lookup, cookies, trustForwardedClientIP)
	return server
}

func performSignUp(server http.Handler, body string, session *http.Cookie) *httptest.ResponseRecorder {
	request := newSignUpRequest(server, body)
	if session != nil {
		request.AddCookie(session)
	}
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	return response
}

func newSignUpRequest(server http.Handler, body string) *http.Request {
	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		panic(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/sign-up", strings.NewReader(body))
	request.RemoteAddr = "203.0.113.10:54321"
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	return request
}
