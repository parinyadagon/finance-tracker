package authhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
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

const authJSONLimit = 16 << 10
const authJSONPassword = "  รหัสผ่านที่ยาวพอ🔐  "

type authJSONEndpoint struct {
	name, body string
	status     int
}

var authJSONEndpoints = []authJSONEndpoint{
	{name: "sign-up", body: `{"username":"Alice_01","email":"Alice@example.com","password":"` + authJSONPassword + `"}`, status: http.StatusCreated},
	{name: "login", body: `{"identifier":"Alice@example.com","password":"` + authJSONPassword + `"}`, status: http.StatusOK},
	{name: "change-password", body: `{"password":"` + authJSONPassword + `"}`, status: http.StatusNoContent},
}

type authJSONFixture struct {
	server    http.Handler
	logs      bytes.Buffer
	signup    stubSignUpUseCase
	login     stubLoginUseCase
	change    stubChangePasswordUseCase
	lookupErr error
}

func newAuthJSONFixture() *authJSONFixture {
	f := &authJSONFixture{lookupErr: application.ErrUnauthenticated}
	f.signup.enabled = true
	f.signup.result = application.SignUpResult{Username: "alice_01", Email: "Alice@example.com",
		SessionToken: "VERY_SECRET_SESSION", ExpiresAt: time.Now().Add(24 * time.Hour)}
	f.login.result = application.LoginResult{Username: "alice_01", Email: "Alice@example.com",
		SessionToken: "VERY_SECRET_SESSION", ExpiresAt: time.Now().Add(24 * time.Hour)}
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(&f.logs, nil)), httpapi.SecurityOptions{
			Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"},
		})
	authhttp.RegisterSignUp(server, &f.signup, lookupFunc(func(context.Context, string) (application.CurrentSession, error) {
		return application.CurrentSession{UserID: "owner"}, f.lookupErr
	}), cookies, false)
	authhttp.RegisterLogin(server, &f.login, cookies, false)
	authhttp.RegisterChangePassword(server, &f.change, cookies)
	f.server = server
	return f
}

func (f *authJSONFixture) request(t *testing.T, endpoint, body string) *http.Request {
	t.Helper()
	bootstrap := httptest.NewRecorder()
	f.server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/"+endpoint, strings.NewReader(body))
	request.RemoteAddr = "203.0.113.10:12345"
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	return request
}

func (f *authJSONFixture) perform(t *testing.T, endpoint, body string) *httptest.ResponseRecorder {
	t.Helper()
	request := f.request(t, endpoint, body)
	if endpoint == "change-password" {
		request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_SESSION"})
	}
	response := httptest.NewRecorder()
	f.server.ServeHTTP(response, request)
	return response
}

func (f *authJSONFixture) calls() int {
	return len(f.signup.calls) + len(f.login.calls) + len(f.change.calls)
}

func (f *authJSONFixture) assertDecodedCommand(t *testing.T, endpoint string) {
	t.Helper()
	if f.calls() != 1 {
		t.Fatalf("use case calls=%d; want exactly 1", f.calls())
	}
	switch endpoint {
	case "sign-up":
		command := f.signup.calls[0]
		if command.Username != "Alice_01" || command.Email != "Alice@example.com" ||
			command.Password != authJSONPassword || command.ClientIP != "203.0.113.10" || command.RequestID == "" {
			t.Fatalf("unexpected signup command: %#v", command)
		}
	case "login":
		command := f.login.calls[0]
		if command.Identifier != "Alice@example.com" || command.Password != authJSONPassword ||
			command.ClientIP != "203.0.113.10" || command.RequestID == "" {
			t.Fatalf("unexpected login command: %#v", command)
		}
	case "change-password":
		command := f.change.calls[0]
		if command.Password != authJSONPassword || command.SessionTokenHash != application.HashSessionToken("VERY_SECRET_SESSION") || command.RequestID == "" {
			t.Fatalf("unexpected password change command: %#v", command)
		}
	}
}

func (f *authJSONFixture) assertRejected(t *testing.T, response *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	assertErrorResponse(t, response, status, code)
	var payload httpapi.ErrorResponse
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.RequestID != response.Header().Get("X-Request-ID") || len(payload.FieldErrors) != 0 {
		t.Fatalf("unexpected syntax/guard envelope: %#v", payload)
	}
	if f.calls() != 0 || len(response.Header().Values("Set-Cookie")) != 0 {
		t.Fatalf("rejected request reached use case or changed cookies: calls=%d headers=%#v", f.calls(), response.Header())
	}
	if strings.Contains(response.Body.String(), "VERY_SECRET") || strings.Contains(f.logs.String(), "VERY_SECRET") ||
		strings.Contains(f.logs.String(), authJSONPassword) {
		t.Fatal("Auth request secrets leaked into response/logs")
	}
}

func TestAuthJSONAcceptsObjectsThroughTheByteLimit(t *testing.T) {
	for _, endpoint := range authJSONEndpoints {
		for _, size := range []int{len(endpoint.body) + 5, authJSONLimit - 1, authJSONLimit} {
			name := endpoint.name + "/" + map[int]string{authJSONLimit - 1: "below limit", authJSONLimit: "at limit"}[size]
			t.Run(name, func(t *testing.T) {
				body := "\r\n" + endpoint.body + strings.Repeat(" ", size-2-len(endpoint.body))
				f := newAuthJSONFixture()
				response := f.perform(t, endpoint.name, body)
				if response.Code != endpoint.status {
					t.Fatalf("valid object failed: %d %s", response.Code, response.Body.String())
				}
				f.assertDecodedCommand(t, endpoint.name)
			})
		}
	}
}

func TestAuthJSONRejectsInvalidBodiesBeforeUseCase(t *testing.T) {
	for _, endpoint := range authJSONEndpoints {
		for _, test := range []struct{ name, body string }{
			{name: "null", body: `null`},
			{name: "array", body: `[]`},
			{name: "array of objects", body: `[{}]`},
			{name: "string", body: `"VERY_SECRET_PASSWORD"`},
			{name: "number", body: `123`},
			{name: "boolean", body: `true`},
			{name: "empty", body: ``},
			{name: "whitespace only", body: " \t\r\n"},
			{name: "malformed", body: `{"password":"VERY_SECRET`},
			{name: "wrong field type", body: `{"password":123}`},
			{name: "unknown field", body: `{"unexpected":"VERY_SECRET_UNKNOWN"}`},
			{name: "trailing object", body: endpoint.body + ` {"password":"VERY_SECRET_OTHER"}`},
			{name: "trailing null", body: endpoint.body + ` null`},
			{name: "trailing array", body: endpoint.body + ` []`},
			{name: "trailing string", body: endpoint.body + ` "VERY_SECRET_OTHER"`},
			{name: "trailing number", body: endpoint.body + ` 123`},
			{name: "trailing boolean", body: endpoint.body + ` false`},
			{name: "trailing malformed JSON", body: endpoint.body + ` {`},
		} {
			t.Run(endpoint.name+"/"+test.name, func(t *testing.T) {
				f := newAuthJSONFixture()
				f.assertRejected(t, f.perform(t, endpoint.name, test.body), http.StatusBadRequest, "BAD_REQUEST")
			})
		}
	}
}

func TestAuthJSONRejectsOversizedBodiesIncludingTrailingContent(t *testing.T) {
	for _, endpoint := range authJSONEndpoints {
		for _, test := range []struct{ name, body string }{
			{name: "field", body: `{"password":"VERY_SECRET_` + strings.Repeat("ก", authJSONLimit) + `"}`},
			{name: "one byte over limit", body: endpoint.body + strings.Repeat(" ", authJSONLimit+1-len(endpoint.body))},
			{name: "trailing JSON over limit", body: endpoint.body + ` null` + strings.Repeat(" ", authJSONLimit)},
			{name: "non-object over limit", body: `null` + strings.Repeat(" ", authJSONLimit)},
			{name: "malformed over limit", body: `{"password":` + strings.Repeat(" ", authJSONLimit)},
		} {
			t.Run(endpoint.name+"/"+test.name, func(t *testing.T) {
				f := newAuthJSONFixture()
				f.assertRejected(t, f.perform(t, endpoint.name, test.body), http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE")
			})
		}
	}
}

type trackedAuthJSONBody struct {
	io.ReadCloser
	reads int
}

func (b *trackedAuthJSONBody) Read(p []byte) (int, error) {
	b.reads++
	return b.ReadCloser.Read(p)
}

func TestAuthJSONKeepsEndpointGuardPrecedence(t *testing.T) {
	for _, body := range []string{`null`, strings.Repeat(" ", authJSONLimit+1)} {
		for _, guard := range []string{"disabled signup", "authenticated signup", "missing password session", "empty password session"} {
			t.Run(guard+"/"+map[bool]string{true: "oversized", false: "non-object"}[len(body) > authJSONLimit], func(t *testing.T) {
				f := newAuthJSONFixture()
				endpoint, status, code := "sign-up", http.StatusForbidden, "SIGNUP_DISABLED"
				if strings.Contains(guard, "password") {
					endpoint, status, code = "change-password", http.StatusUnauthorized, "UNAUTHENTICATED"
				}
				request := f.request(t, endpoint, body)
				switch guard {
				case "disabled signup":
					f.signup.enabled = false
				case "authenticated signup":
					f.lookupErr = nil
					request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_SESSION"})
					status, code = http.StatusConflict, "ALREADY_AUTHENTICATED"
				case "empty password session":
					request.AddCookie(&http.Cookie{Name: "finance_session", Value: ""})
				}
				tracked := &trackedAuthJSONBody{ReadCloser: request.Body}
				request.Body = tracked
				response := httptest.NewRecorder()
				f.server.ServeHTTP(response, request)
				f.assertRejected(t, response, status, code)
				if tracked.reads != 0 {
					t.Fatal("endpoint guard allowed the decoder to read the body")
				}
			})
		}
	}
}

func TestAuthJSONKeepsRequestProtectionPrecedence(t *testing.T) {
	for _, endpoint := range authJSONEndpoints {
		for _, guard := range []string{"origin", "csrf", "fetch metadata"} {
			for _, body := range []string{`null`, strings.Repeat(" ", authJSONLimit+1)} {
				t.Run(endpoint.name+"/"+guard+"/"+map[bool]string{true: "oversized", false: "non-object"}[len(body) > authJSONLimit], func(t *testing.T) {
					f := newAuthJSONFixture()
					request := f.request(t, endpoint.name, body)
					code := "REQUEST_ORIGIN_INVALID"
					switch guard {
					case "origin":
						request.Header.Set("Origin", "https://evil.example")
					case "csrf":
						request.Header.Del("X-CSRF-Token")
						code = "CSRF_INVALID"
					case "fetch metadata":
						request.Header.Set("Sec-Fetch-Site", "cross-site")
					}
					tracked := &trackedAuthJSONBody{ReadCloser: request.Body}
					request.Body = tracked
					response := httptest.NewRecorder()
					f.server.ServeHTTP(response, request)
					f.assertRejected(t, response, http.StatusForbidden, code)
					if tracked.reads != 0 {
						t.Fatal("request protection allowed the decoder to read the body")
					}
				})
			}
		}
	}
}

func TestAuthJSONKeepsBusinessValidationInUseCases(t *testing.T) {
	for _, endpoint := range authJSONEndpoints {
		t.Run(endpoint.name, func(t *testing.T) {
			f := newAuthJSONFixture()
			validation := &application.ValidationError{FieldErrors: map[string][]string{"password": {"invalid"}}}
			f.signup.err, f.change.err = validation, validation
			f.login.err = &application.LoginFailureError{}
			response := f.perform(t, endpoint.name, `{}`)
			status, code := http.StatusUnprocessableEntity, "VALIDATION_ERROR"
			if endpoint.name == "login" {
				status, code = http.StatusUnauthorized, "UNAUTHENTICATED"
			}
			assertErrorResponse(t, response, status, code)
			if f.calls() != 1 || len(response.Header().Values("Set-Cookie")) != 0 {
				t.Fatal("syntactically valid object bypassed business validation or changed cookies")
			}
			var payload httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if endpoint.name != "login" && (len(payload.FieldErrors["password"]) != 1 || payload.FieldErrors["password"][0] != "invalid") {
				t.Fatalf("business fieldErrors changed: %#v", payload)
			}
		})
	}
}
