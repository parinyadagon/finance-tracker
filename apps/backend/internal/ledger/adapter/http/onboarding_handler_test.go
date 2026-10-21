package ledgerhttp_test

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

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type available struct{}

func (available) PingContext(context.Context) error { return nil }
func (available) CheckSchema(context.Context) error { return nil }

type sessionLookup func(context.Context, string) (authapplication.CurrentSession, error)

func (f sessionLookup) Lookup(ctx context.Context, token string) (authapplication.CurrentSession, error) {
	return f(ctx, token)
}

type ledgerStub struct {
	prepareOwners    []string
	createdOwner     string
	createdInput     ledgerapplication.CreateFirstAccountInput
	createdResult    ledgerapplication.AccountResult
	createdCalls     int
	createErr        error
	additionalOwner  string
	additionalInput  ledgerapplication.CreateAccountInput
	additionalResult ledgerapplication.AccountResult
	additionalCalls  int
	additionalErr    error
	listedOwner      string
	listedResults    []ledgerapplication.AccountResult
	updatedOwner     string
	updatedID        string
	updatedInput     ledgerapplication.UpdateAccountInput
	updatedResult    ledgerapplication.AccountResult
	updatedErr       error
	updatedCalls     int
}

func (s *ledgerStub) PrepareDefaultCategories(_ context.Context, owner string) error {
	s.prepareOwners = append(s.prepareOwners, owner)
	return nil
}

func (s *ledgerStub) CreateFirstAccount(_ context.Context, owner string, input ledgerapplication.CreateFirstAccountInput) (ledgerapplication.AccountResult, error) {
	s.createdOwner, s.createdInput = owner, input
	s.createdCalls++
	return s.createdResult, s.createErr
}

func (s *ledgerStub) CreateAccount(_ context.Context, owner string, input ledgerapplication.CreateAccountInput) (ledgerapplication.AccountResult, error) {
	s.additionalOwner, s.additionalInput = owner, input
	s.additionalCalls++
	return s.additionalResult, s.additionalErr
}

func (s *ledgerStub) ListActiveAccounts(_ context.Context, owner string) ([]ledgerapplication.AccountResult, error) {
	s.listedOwner = owner
	return s.listedResults, nil
}

func (s *ledgerStub) UpdateAccount(_ context.Context, owner, accountID string, input ledgerapplication.UpdateAccountInput) (ledgerapplication.AccountResult, error) {
	s.updatedOwner, s.updatedID, s.updatedInput = owner, accountID, input
	s.updatedCalls++
	return s.updatedResult, s.updatedErr
}

func newLedgerServer(service *ledgerStub, lookup sessionLookup, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{
			Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"},
		})
	ledgerhttp.RegisterOnboarding(server, service, lookup, cookies)
	ledgerhttp.RegisterAccounts(server, service, lookup, cookies)
	return server
}

func authorizedRequest(method, path, body string) *http.Request {
	request := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "SECRET_SESSION"})
	if method != http.MethodGet {
		token := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		request.AddCookie(&http.Cookie{Name: "finance_csrf", Value: token})
		request.Header.Set("X-CSRF-Token", token)
		request.Header.Set("Origin", "http://127.0.0.1:3000")
		request.Header.Set("Sec-Fetch-Site", "same-origin")
	}
	return request
}

func TestPrepareUsesAuthenticatedOwnerAndReturnsNoContent(t *testing.T) {
	service := &ledgerStub{}
	lookup := sessionLookup(func(_ context.Context, token string) (authapplication.CurrentSession, error) {
		if token != "SECRET_SESSION" {
			t.Fatalf("unexpected session token: %q", token)
		}
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	})
	var logs bytes.Buffer
	server := newLedgerServer(service, lookup, &logs)
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/prepare", ""))
	if response.Code != http.StatusNoContent || response.Body.Len() != 0 {
		t.Fatalf("prepare response = %d %q", response.Code, response.Body.String())
	}
	if len(service.prepareOwners) != 1 || service.prepareOwners[0] != "owner-1" {
		t.Fatalf("prepare owners = %#v", service.prepareOwners)
	}
}

func TestCompleteCreatesFirstAccountWithStringMoney(t *testing.T) {
	service := &ledgerStub{createdResult: ledgerapplication.AccountResult{
		ID: "account-1", Name: "เงินสด", AccountType: "cash", OpeningBalanceMinor: -125075,
		BalanceMinor: -125075, TrackingStartDate: "2026-09-22", Version: 1,
	}}
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	})
	var logs bytes.Buffer
	server := newLedgerServer(service, lookup, &logs)
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/complete",
		`{"name":"เงินสด","type":"cash","openingBalanceMinor":"-125075","trackingStartDate":"2026-09-22"}`))
	if response.Code != http.StatusCreated {
		t.Fatalf("complete response = %d %q", response.Code, response.Body.String())
	}
	if service.createdOwner != "owner-1" || service.createdInput.OpeningBalanceMinor != -125075 ||
		service.createdInput.Name != "เงินสด" || service.createdInput.AccountType != "cash" ||
		service.createdInput.TrackingStartDate != "2026-09-22" {
		t.Fatalf("complete command = %q %#v", service.createdOwner, service.createdInput)
	}
	var payload map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if len(payload) != 8 || payload["hasBeenUsed"] != false || payload["id"] != "account-1" || payload["name"] != "เงินสด" ||
		payload["type"] != "cash" || payload["openingBalanceMinor"] != "-125075" ||
		payload["balanceMinor"] != "-125075" || payload["trackingStartDate"] != "2026-09-22" ||
		payload["version"] != float64(1) {
		t.Fatalf("complete payload = %#v", payload)
	}
	if bytes.Contains(logs.Bytes(), []byte("owner-1")) || bytes.Contains(logs.Bytes(), []byte("-125075")) ||
		bytes.Contains(logs.Bytes(), []byte("SECRET_SESSION")) {
		t.Fatalf("sensitive data in logs: %s", logs.String())
	}
}

func TestCompletePreservesSignedInt64MoneyBounds(t *testing.T) {
	for _, tc := range []struct {
		wire  string
		value int64
	}{
		{"0", 0}, {"9223372036854775807", 9223372036854775807},
		{"-9223372036854775808", -9223372036854775808},
	} {
		t.Run(tc.wire, func(t *testing.T) {
			service := &ledgerStub{createdResult: ledgerapplication.AccountResult{OpeningBalanceMinor: tc.value, BalanceMinor: tc.value}}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			body := `{"name":"Cash","type":"cash","openingBalanceMinor":"` + tc.wire + `","trackingStartDate":"2026-09-22"}`
			server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/complete", body))
			if response.Code != http.StatusCreated || service.createdInput.OpeningBalanceMinor != tc.value ||
				!strings.Contains(response.Body.String(), `"balanceMinor":"`+tc.wire+`"`) {
				t.Fatalf("money round trip = %d, %#v, %s", response.Code, service.createdInput, response.Body.String())
			}
		})
	}
}

func TestPrepareRejectsBusinessBody(t *testing.T) {
	for _, tc := range []struct {
		body   string
		status int
	}{
		{`{}`, http.StatusBadRequest},
		{strings.Repeat("x", 17<<10), http.StatusRequestEntityTooLarge},
	} {
		service := &ledgerStub{}
		server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
			return authapplication.CurrentSession{UserID: "owner-1"}, nil
		}), &bytes.Buffer{})
		response := httptest.NewRecorder()
		server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/prepare", tc.body))
		if response.Code != tc.status || len(service.prepareOwners) != 0 {
			t.Fatalf("prepare body response = %d, calls = %#v", response.Code, service.prepareOwners)
		}
	}
}

func TestCompleteRejectsMalformedAndOversizedRequestsBeforeUseCase(t *testing.T) {
	valid := `{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}`
	cases := []struct {
		name, body, field string
		status            int
		code              string
	}{
		{"empty", "", "", 400, "BAD_REQUEST"},
		{"array", `[]`, "", 400, "BAD_REQUEST"},
		{"null", `null`, "", 400, "BAD_REQUEST"},
		{"unknown field", `{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22","userId":"other"}`, "", 400, "BAD_REQUEST"},
		{"trailing object", valid + `{}`, "", 400, "BAD_REQUEST"},
		{"trailing garbage", valid + `?`, "", 400, "BAD_REQUEST"},
		{"malformed within limit", `?`, "", 400, "BAD_REQUEST"},
		{"oversized", valid + strings.Repeat(" ", 17<<10), "", 413, "REQUEST_TOO_LARGE"},
		{"malformed oversized", `?` + strings.Repeat("x", 17<<10), "", 413, "REQUEST_TOO_LARGE"},
		{"missing opening balance", `{"name":"Cash","type":"cash","trackingStartDate":"2026-09-22"}`, "openingBalanceMinor", 422, "VALIDATION_ERROR"},
		{"fraction", `{"name":"Cash","type":"cash","openingBalanceMinor":"1.5","trackingStartDate":"2026-09-22"}`, "openingBalanceMinor", 422, "VALIDATION_ERROR"},
		{"overflow", `{"name":"Cash","type":"cash","openingBalanceMinor":"9223372036854775808","trackingStartDate":"2026-09-22"}`, "openingBalanceMinor", 422, "VALIDATION_ERROR"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/complete", tc.body))
			var payload httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if response.Code != tc.status || payload.Code != tc.code || service.createdCalls != 0 {
				t.Fatalf("response = %d %#v, create calls = %d", response.Code, payload, service.createdCalls)
			}
			if tc.field != "" && len(payload.FieldErrors[tc.field]) == 0 {
				t.Fatalf("missing %s error in %#v", tc.field, payload.FieldErrors)
			}
		})
	}
}

func TestCompleteAcceptsExactly16KiBRequestBody(t *testing.T) {
	valid := `{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}`
	body := valid + strings.Repeat(" ", 16<<10-len(valid))
	service := &ledgerStub{}
	server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), &bytes.Buffer{})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/complete", body))
	if response.Code != http.StatusCreated || service.createdCalls != 1 {
		t.Fatalf("exact-limit response = %d %q, create calls = %d", response.Code, response.Body.String(), service.createdCalls)
	}
}

func TestCompleteMapsLedgerValidationAndConflict(t *testing.T) {
	cases := []struct {
		name         string
		serviceError error
		status       int
		code, field  string
	}{
		{"invalid fields", &ledgerapplication.ValidationError{FieldErrors: map[string][]string{
			"name": {"invalid"}, "accountType": {"invalid"}, "trackingStartDate": {"invalid"},
		}}, 422, "VALIDATION_ERROR", "type"},
		{"completed", ledgerapplication.ErrOnboardingAlreadyCompleted, 409, "ONBOARDING_ALREADY_COMPLETED", ""},
		{"database failure", errors.New("postgres://VERY_SECRET"), 500, "INTERNAL_ERROR", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{createErr: tc.serviceError}
			var logs bytes.Buffer
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &logs)
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/complete",
				`{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}`))
			var payload httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if response.Code != tc.status || payload.Code != tc.code || service.createdCalls != 1 {
				t.Fatalf("response = %d %#v, create calls = %d", response.Code, payload, service.createdCalls)
			}
			if tc.field != "" && (len(payload.FieldErrors[tc.field]) == 0 || len(payload.FieldErrors["accountType"]) != 0) {
				t.Fatalf("field mapping = %#v", payload.FieldErrors)
			}
			if strings.Contains(response.Body.String()+logs.String(), "VERY_SECRET") {
				t.Fatal("database details leaked")
			}
		})
	}
}

func TestAccountsListsOnlyCurrentOwnerWithArrayResponse(t *testing.T) {
	for _, tc := range []struct {
		name     string
		accounts []ledgerapplication.AccountResult
		want     int
	}{
		{"before onboarding", nil, 0},
		{"active account", []ledgerapplication.AccountResult{{
			ID: "account-1", Name: "Bank", AccountType: "bank", OpeningBalanceMinor: 5000,
			BalanceMinor: 5000, TrackingStartDate: "2026-09-22", Version: 1,
		}}, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{listedResults: tc.accounts}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodGet, "/api/accounts", ""))
			var payload []map[string]any
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if response.Code != http.StatusOK || payload == nil || len(payload) != tc.want || service.listedOwner != "owner-1" {
				t.Fatalf("list response = %d %#v, owner = %q", response.Code, payload, service.listedOwner)
			}
			if tc.want == 1 && (len(payload[0]) != 8 || payload[0]["hasBeenUsed"] != false || payload[0]["openingBalanceMinor"] != "5000" ||
				payload[0]["balanceMinor"] != "5000") {
				t.Fatalf("account representation = %#v", payload[0])
			}
		})
	}
}

func TestLedgerRoutesEnforceSessionAndSafeRequestBoundary(t *testing.T) {
	for _, route := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/onboarding/prepare", ""},
		{http.MethodPost, "/api/onboarding/complete", `{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}`},
		{http.MethodGet, "/api/accounts", ""},
		{http.MethodPost, "/api/accounts", `{"name":"Savings","type":"bank","openingBalanceMinor":"-125075","trackingStartDate":"2026-09-22"}`},
	} {
		t.Run(route.method+" "+route.path, func(t *testing.T) {
			service := &ledgerStub{}
			lookupCalls := 0
			lookupError := error(nil)
			lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				lookupCalls++
				if lookupError != nil {
					return authapplication.CurrentSession{}, lookupError
				}
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			})
			var logs bytes.Buffer
			server := newLedgerServer(service, lookup, &logs)
			call := func(request *http.Request, want int) *httptest.ResponseRecorder {
				t.Helper()
				response := httptest.NewRecorder()
				server.ServeHTTP(response, request)
				if response.Code != want {
					t.Fatalf("%s response = %d %q; want %d", route.path, response.Code, response.Body.String(), want)
				}
				return response
			}
			missing := authorizedRequest(route.method, route.path, route.body)
			if route.method == http.MethodGet {
				missing.Header.Del("Cookie")
			} else {
				missing.Header.Set("Cookie", "finance_csrf="+missing.Header.Get("X-CSRF-Token"))
			}
			call(missing, http.StatusUnauthorized)
			if lookupCalls != 0 {
				t.Fatal("missing session reached lookup")
			}
			lookupError = authapplication.ErrUnauthenticated
			invalid := call(authorizedRequest(route.method, route.path, route.body), http.StatusUnauthorized)
			if len(invalid.Result().Cookies()) != 2 {
				t.Fatal("invalid session did not expire both auth cookies")
			}
			lookupError = errors.New("postgres://VERY_SECRET")
			infrastructure := call(authorizedRequest(route.method, route.path, route.body), http.StatusInternalServerError)
			if len(infrastructure.Result().Cookies()) != 0 {
				t.Fatal("infrastructure failure expired auth cookies")
			}
			lookupError = nil
			if route.method == http.MethodPost {
				for _, change := range []func(*http.Request){
					func(r *http.Request) { r.Header.Del("X-CSRF-Token") },
					func(r *http.Request) { r.Header.Del("Origin") },
					func(r *http.Request) { r.Header.Set("Origin", "https://other.example") },
					func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") },
				} {
					before := lookupCalls
					request := authorizedRequest(route.method, route.path, route.body)
					change(request)
					call(request, http.StatusForbidden)
					if lookupCalls != before {
						t.Fatal("unsafe request reached session lookup")
					}
				}
			}
			wantSuccess := map[string]int{
				"/api/onboarding/prepare": 204, "/api/onboarding/complete": 201, "/api/accounts": 200,
			}[route.path]
			if route.method == http.MethodPost && route.path == "/api/accounts" {
				wantSuccess = http.StatusCreated
			}
			call(authorizedRequest(route.method, route.path, route.body), wantSuccess)
			if !strings.Contains(logs.String(), `"route":"`+route.path+`"`) ||
				strings.Contains(logs.String(), "SECRET_SESSION") || strings.Contains(logs.String(), "VERY_SECRET") ||
				strings.Contains(logs.String(), "openingBalanceMinor") {
				t.Fatalf("unsafe or unmatched request log: %s", logs.String())
			}
		})
	}
}
