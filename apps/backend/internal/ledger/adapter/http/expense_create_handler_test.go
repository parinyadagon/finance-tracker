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

type expenseCreator struct {
	owner, key string
	input      application.CreateExpenseInput
	calls      int
	err        error
}

func TestExpenseHTTPMapsErrorsWithoutLeakingInternalFields(t *testing.T) {
	for _, tc := range []struct {
		name        string
		err         error
		status      int
		code, field string
	}{
		{"conflict", application.ErrIdempotencyConflict, 409, "IDEMPOTENCY_CONFLICT", ""},
		{"missing account", application.ErrAccountNotFound, 422, "VALIDATION_ERROR", "sourceAccountId"},
		{"missing category", application.ErrCategoryNotFound, 422, "VALIDATION_ERROR", "categoryId"},
		{"balance overflow", &application.ValidationError{FieldErrors: map[string][]string{"amountMinor": {"invalid"}}}, 422, "VALIDATION_ERROR", "amountMinor"},
		{"invalid", &application.ValidationError{FieldErrors: map[string][]string{"note": {"invalid"}, "occurredAt": {"invalid"}, "userId": {"SECRET_OWNER"}, "destinationAccountId": {"SECRET_DESTINATION"}}}, 422, "VALIDATION_ERROR", "note"},
		{"driver", errors.New("SECRET_DRIVER"), 500, "INTERNAL_ERROR", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &expenseCreator{err: tc.err}
			var logs bytes.Buffer
			response := httptest.NewRecorder()
			expenseServer(s, &logs).ServeHTTP(response, expenseRequest(validExpenseBody))
			var result httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if response.Code != tc.status || result.Code != tc.code || (tc.field != "" && len(result.FieldErrors[tc.field]) == 0) {
				t.Fatalf("response=%d %s", response.Code, response.Body.String())
			}
			for _, secret := range []string{"SECRET_DRIVER", "SECRET_OWNER", "SECRET_DESTINATION", "SECRET_SESSION", "intent-0123456789"} {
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

func TestExpenseHTTPRejectsMalformedBodiesAndUnprotectedRequests(t *testing.T) {
	for _, body := range []string{`null`, `[]`, `{}`, validExpenseBody + ` {}`, strings.Replace(validExpenseBody, `"note":"เงินเดือน"`, `"userId":"other"`, 1), strings.Replace(validExpenseBody, "sourceAccountId", "destinationAccountId", 1), strings.Replace(validExpenseBody, `"99999999999999"`, `1`, 1), `{`, strings.Repeat("x", 16385)} {
		s := &expenseCreator{}
		var logs bytes.Buffer
		response := httptest.NewRecorder()
		expenseServer(s, &logs).ServeHTTP(response, expenseRequest(body))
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
		s := &expenseCreator{}
		var logs bytes.Buffer
		r := expenseRequest(validExpenseBody)
		change(r)
		response := httptest.NewRecorder()
		expenseServer(s, &logs).ServeHTTP(response, r)
		if response.Code < 400 || s.calls != 0 {
			t.Fatalf("unprotected=%d calls=%d", response.Code, s.calls)
		}
	}
}

func TestExpenseHTTPRejectsInvalidMoneyAndKeyBeforeUseCase(t *testing.T) {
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
			s := &expenseCreator{}
			var logs bytes.Buffer
			server := expenseServer(s, &logs)
			body := validExpenseBody
			if tc.old != "" {
				body = strings.Replace(body, tc.old, tc.replacement, 1)
			}
			r := expenseRequest(body)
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

func (s *expenseCreator) CreateExpense(_ context.Context, owner, key string, input application.CreateExpenseInput) (application.ExpenseResult, error) {
	s.owner, s.key, s.input = owner, key, input
	s.calls++
	return application.ExpenseResult{ID: "00000000-0000-0000-0000-000000000001", Version: 1}, s.err
}

func expenseServer(s *expenseCreator, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-from-session"}, nil
	})
	ledgerhttp.RegisterExpense(server, s, lookup, cookies)
	return server
}

const validExpenseBody = `{"sourceAccountId":"00000000-0000-0000-0000-000000000002","categoryId":"00000000-0000-0000-0000-000000000003","amountMinor":"99999999999999","note":"เงินเดือน","occurredAt":"2026-09-29T12:34:56+07:00"}`

func expenseRequest(body string) *http.Request {
	r := authorizedRequest(http.MethodPost, "/api/transactions/expense", body)
	r.Header.Set("Idempotency-Key", "intent-0123456789")
	return r
}

func TestExpenseHTTPUsesSessionAndStringMoney(t *testing.T) {
	s := &expenseCreator{}
	var logs bytes.Buffer
	server := expenseServer(s, &logs)
	response := httptest.NewRecorder()
	server.ServeHTTP(response, expenseRequest(validExpenseBody))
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
	if s.owner != "owner-from-session" || s.key != "intent-0123456789" || s.input.SourceAccountID != "00000000-0000-0000-0000-000000000002" || s.input.AmountMinor != 99999999999999 || !s.input.OccurredAt.Equal(time.Date(2026, 9, 29, 5, 34, 56, 0, time.UTC)) {
		t.Fatalf("command=%#v", s)
	}
}
