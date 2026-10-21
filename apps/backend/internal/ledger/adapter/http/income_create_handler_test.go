package ledgerhttp_test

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

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type incomeCreator struct {
	owner, key string
	input      application.CreateIncomeInput
	calls      int
	err        error
}

func TestIncomeHTTPMapsErrorsWithoutLeakingInternalFields(t *testing.T) {
	for _, tc := range []struct {
		name        string
		err         error
		status      int
		code, field string
	}{
		{"conflict", application.ErrIdempotencyConflict, 409, "IDEMPOTENCY_CONFLICT", ""},
		{"missing account", application.ErrAccountNotFound, 422, "VALIDATION_ERROR", "destinationAccountId"},
		{"missing category", application.ErrCategoryNotFound, 422, "VALIDATION_ERROR", "categoryId"},
		{"balance overflow", &application.ValidationError{FieldErrors: map[string][]string{"amountMinor": {"invalid"}}}, 422, "VALIDATION_ERROR", "amountMinor"},
		{"invalid", &application.ValidationError{FieldErrors: map[string][]string{"note": {"invalid"}, "occurredAt": {"invalid"}, "userId": {"SECRET_OWNER"}}}, 422, "VALIDATION_ERROR", "note"},
		{"driver", errors.New("SECRET_DRIVER"), 500, "INTERNAL_ERROR", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &incomeCreator{err: tc.err}
			var logs bytes.Buffer
			response := httptest.NewRecorder()
			incomeServer(s, &logs).ServeHTTP(response, incomeRequest(validIncomeBody))
			var result httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if response.Code != tc.status || result.Code != tc.code || (tc.field != "" && len(result.FieldErrors[tc.field]) == 0) {
				t.Fatalf("response=%d %s", response.Code, response.Body.String())
			}
			for _, secret := range []string{"SECRET_DRIVER", "SECRET_OWNER", "SECRET_SESSION", "intent-0123456789"} {
				if strings.Contains(response.Body.String()+logs.String(), secret) {
					t.Fatalf("leaked %s", secret)
				}
			}
			if result.RequestID == "" || response.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("missing safe error headers")
			}
		})
	}
}

func TestIncomeHTTPRejectsMalformedBodiesAndUnprotectedRequests(t *testing.T) {
	for _, body := range []string{`null`, `[]`, `{}`, validIncomeBody + ` {}`, strings.Replace(validIncomeBody, `"note":"เงินเดือน"`, `"userId":"other"`, 1), strings.Replace(validIncomeBody, `"99999999999999"`, `1`, 1), `{`, strings.Repeat("x", 16385)} {
		s := &incomeCreator{}
		var logs bytes.Buffer
		response := httptest.NewRecorder()
		incomeServer(s, &logs).ServeHTTP(response, incomeRequest(body))
		if response.Code < 400 || s.calls != 0 {
			t.Fatalf("response=%d calls=%d", response.Code, s.calls)
		}
		if len(body) > 16384 && response.Code != 413 {
			t.Fatalf("size=%d", response.Code)
		}
	}
	for _, change := range []func(*http.Request){
		func(r *http.Request) { r.Header.Del("Cookie") },
		func(r *http.Request) { r.Header.Del("X-CSRF-Token") },
		func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") },
		func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") },
		func(r *http.Request) { r.Header.Add("Idempotency-Key", "second-intent-012345") },
	} {
		s := &incomeCreator{}
		var logs bytes.Buffer
		r := incomeRequest(validIncomeBody)
		change(r)
		response := httptest.NewRecorder()
		incomeServer(s, &logs).ServeHTTP(response, r)
		if response.Code < 400 || s.calls != 0 {
			t.Fatalf("unprotected=%d calls=%d", response.Code, s.calls)
		}
	}
}

type readViewsStub struct {
	owner string
	err   error
	empty bool
}

func (s *readViewsStub) ListActiveIncomeCategories(_ context.Context, owner string) ([]application.CategoryResult, error) {
	s.owner = owner
	if s.empty {
		return nil, s.err
	}
	return []application.CategoryResult{{ID: "category-1", Name: "เงินเดือน", Color: "#123456", Icon: "wallet", Version: 1}}, s.err
}
func (s *readViewsStub) ListActiveExpenseCategories(_ context.Context, owner string) ([]application.CategoryResult, error) {
	s.owner = owner
	if s.empty {
		return nil, s.err
	}
	return []application.CategoryResult{{ID: "category-1", Name: "อาหาร", Color: "#123456", Icon: "wallet", Version: 1}}, s.err
}
func (s *readViewsStub) ListRecentTransactions(_ context.Context, owner string) ([]application.TransactionResult, error) {
	s.owner = owner
	if s.empty {
		return nil, s.err
	}
	accountID, accountName, categoryID, categoryName, note := "account-1", "Cash", "category-1", "เงินเดือน", "note"
	return []application.TransactionResult{{ID: "income-1", Type: "income", AmountMinor: 99999999999999, DestinationAccountID: &accountID, DestinationAccountName: &accountName, CategoryID: &categoryID, CategoryName: &categoryName, Note: &note, OccurredAt: time.Date(2026, 9, 29, 12, 34, 56, 123000000, time.FixedZone("Bangkok", 7*3600)), Version: 1}}, s.err
}

func TestReadViewsHTTPReturnsOwnerScopedContracts(t *testing.T) {
	s := &readViewsStub{}
	var logs bytes.Buffer
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(&logs, nil)), httpapi.SecurityOptions{Cookies: webcookie.NewPolicy(false)})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-from-session"}, nil
	})
	ledgerhttp.RegisterReadViews(server, s, lookup, webcookie.NewPolicy(false))
	for _, path := range []string{"/api/categories/income", "/api/categories/expense", "/api/transactions/recent"} {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, authorizedRequest(http.MethodGet, path, ""))
		if response.Code != 200 || s.owner != "owner-from-session" {
			t.Fatalf("response=%d %s owner=%s", response.Code, response.Body.String(), s.owner)
		}
		if strings.Contains(response.Body.String(), "userId") {
			t.Fatal("owner leaked")
		}
		if path == "/api/transactions/recent" {
			var result []map[string]any
			if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result[0]["amountMinor"] != "99999999999999" || result[0]["occurredAt"] != "2026-09-29T05:34:56.123Z" || result[0]["sourceAccountId"] != nil || result[0]["destinationAccountName"] != "Cash" {
				t.Fatalf("result=%#v", result)
			}
		}
	}
	s.empty = true
	for _, path := range []string{"/api/categories/income", "/api/categories/expense", "/api/transactions/recent"} {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, authorizedRequest(http.MethodGet, path, ""))
		if response.Code != 200 || strings.TrimSpace(response.Body.String()) != "[]" {
			t.Fatalf("empty=%d %s", response.Code, response.Body.String())
		}
		response = httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != 401 {
			t.Fatalf("missing session=%d %s", response.Code, response.Body.String())
		}
	}
}

func TestIncomeHTTPRejectsInvalidMoneyAndKeyBeforeUseCase(t *testing.T) {
	for _, tc := range []struct{ name, old, replacement, key, field string }{
		{"signed", `"99999999999999"`, `"+1"`, "intent-0123456789", "amountMinor"},
		{"decimal", `"99999999999999"`, `"1.5"`, "intent-0123456789", "amountMinor"},
		{"zero", `"99999999999999"`, `"0"`, "intent-0123456789", "amountMinor"},
		{"range", `"99999999999999"`, `"100000000000000"`, "intent-0123456789", "amountMinor"},
		{"overflow", `"99999999999999"`, `"999999999999999999999"`, "intent-0123456789", "amountMinor"},
		{"date only", `"2026-09-29T12:34:56+07:00"`, `"2026-09-29"`, "intent-0123456789", "occurredAt"},
		{"missing key", "", "", "", "idempotencyKey"},
		{"short key", "", "", "short", "idempotencyKey"},
		{"invalid key", "", "", "invalid key 012345", "idempotencyKey"},
		{"long key", "", "", strings.Repeat("x", 129), "idempotencyKey"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &incomeCreator{}
			var logs bytes.Buffer
			server := incomeServer(s, &logs)
			body := validIncomeBody
			if tc.old != "" {
				body = strings.Replace(body, tc.old, tc.replacement, 1)
			}
			r := incomeRequest(body)
			r.Header.Set("Idempotency-Key", tc.key)
			response := httptest.NewRecorder()
			server.ServeHTTP(response, r)
			var result httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if response.Code != 422 || result.Code != "VALIDATION_ERROR" || len(result.FieldErrors[tc.field]) == 0 || s.calls != 0 {
				t.Fatalf("response=%d %s calls=%d", response.Code, response.Body.String(), s.calls)
			}
		})
	}
}

func (s *incomeCreator) CreateIncome(_ context.Context, owner, key string, input application.CreateIncomeInput) (application.IncomeResult, error) {
	s.owner, s.key, s.input = owner, key, input
	s.calls++
	return application.IncomeResult{ID: "00000000-0000-0000-0000-000000000001", Version: 1}, s.err
}

func incomeServer(s *incomeCreator, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-from-session"}, nil
	})
	ledgerhttp.RegisterIncome(server, s, lookup, cookies)
	return server
}

const validIncomeBody = `{"destinationAccountId":"00000000-0000-0000-0000-000000000002","categoryId":"00000000-0000-0000-0000-000000000003","amountMinor":"99999999999999","note":"เงินเดือน","occurredAt":"2026-09-29T12:34:56+07:00"}`

func incomeRequest(body string) *http.Request {
	r := authorizedRequest(http.MethodPost, "/api/transactions/income", body)
	r.Header.Set("Idempotency-Key", "intent-0123456789")
	return r
}

func TestIncomeHTTPUsesSessionAndStringMoney(t *testing.T) {
	s := &incomeCreator{}
	var logs bytes.Buffer
	server := incomeServer(s, &logs)
	response := httptest.NewRecorder()
	server.ServeHTTP(response, incomeRequest(validIncomeBody))
	if response.Code != http.StatusCreated {
		t.Fatalf("response=%d %s", response.Code, response.Body.String())
	}
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result) != 2 || result["version"] != float64(1) || result["id"] == "" {
		t.Fatalf("result=%v", result)
	}
	if s.owner != "owner-from-session" || s.key != "intent-0123456789" || s.input.AmountMinor != 99999999999999 || !s.input.OccurredAt.Equal(time.Date(2026, 9, 29, 5, 34, 56, 0, time.UTC)) {
		t.Fatalf("command=%#v", s)
	}
}
