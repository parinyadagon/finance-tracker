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

const editPath = "/api/transactions/30000000-0000-0000-0000-000000000001"
const editBody = `{"type":"expense","sourceAccountId":"10000000-0000-0000-0000-000000000001","categoryId":"20000000-0000-0000-0000-000000000001","amountMinor":"99999999999999","occurredAt":"2026-09-28T19:00:00+07:00","note":"SECRET_NOTE","version":1}`

type editHTTPStub struct {
	owner, id string
	input     application.UpdateTransactionInput
	result    application.TransactionDetailResult
	err       error
	calls     int
}

func TestTransactionEditHTTPProtectsErrorsBodiesAndSession(t *testing.T) {
	for _, tc := range []struct {
		name   string
		err    error
		status int
		code   string
	}{
		{"conflict", &application.TransactionConflictError{Current: application.TransactionDetailResult{TransactionResult: application.TransactionResult{ID: "id", Type: "income", Version: 2}}}, 409, "RESOURCE_CONFLICT"},
		{"not found", application.ErrTransactionNotFound, 404, "NOT_FOUND"},
		{"validation", &application.ValidationError{FieldErrors: map[string][]string{"version": {"invalid"}, "sourceAccountId": {"invalid"}, "userId": {"SECRET_OWNER"}}}, 422, "VALIDATION_ERROR"},
		{"internal", errors.New("SECRET_DRIVER"), 500, "INTERNAL_ERROR"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &editHTTPStub{err: tc.err}
			var logs bytes.Buffer
			r := httptest.NewRecorder()
			editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, editBody))
			var body map[string]any
			if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if r.Code != tc.status || body["code"] != tc.code || body["requestId"] == "" || r.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("response=%d %s", r.Code, r.Body.String())
			}
			if tc.code == "RESOURCE_CONFLICT" {
				if body["currentVersion"] != float64(2) || body["currentTransaction"].(map[string]any)["id"] != "id" {
					t.Fatalf("conflict=%v", body)
				}
			}
			for _, secret := range []string{"SECRET_OWNER", "SECRET_DRIVER", "SECRET_NOTE"} {
				if strings.Contains(logs.String()+r.Body.String(), secret) {
					t.Fatalf("leaked=%s", secret)
				}
			}
		})
	}
	for _, body := range []string{`null`, `[]`, `{}`, `{`, editBody + ` {}`, strings.Replace(editBody, `"version":1`, `"version":0`, 1), strings.Replace(editBody, `"amountMinor":"99999999999999"`, `"amountMinor":"-1"`, 1), strings.Replace(editBody, `"note":"SECRET_NOTE"`, `"userId":"owner"`, 1), strings.Repeat("x", 16385)} {
		s := &editHTTPStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, body))
		if r.Code < 400 || s.calls != 0 {
			t.Fatalf("body=%s status=%d calls=%d", body, r.Code, s.calls)
		}
		if len(body) > 16384 && r.Code != 413 {
			t.Fatal("body limit not enforced")
		}
	}
	for _, change := range []func(*http.Request){func(r *http.Request) { r.Header.Del("Cookie") }, func(r *http.Request) { r.Header.Del("X-CSRF-Token") }, func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }, func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") }, func(r *http.Request) { r.URL.Path = "/api/transactions/not-a-uuid" }} {
		s := &editHTTPStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		req := authorizedRequest(http.MethodPatch, editPath, editBody)
		change(req)
		editServer(s, &logs).ServeHTTP(r, req)
		if r.Code < 400 || s.calls != 0 {
			t.Fatalf("unprotected=%d calls=%d", r.Code, s.calls)
		}
	}
}

func (s *editHTTPStub) ReadTransaction(_ context.Context, owner, id string) (application.TransactionDetailResult, error) {
	s.owner, s.id = owner, id
	s.calls++
	return s.result, s.err
}
func (s *editHTTPStub) UpdateTransaction(_ context.Context, owner, id string, input application.UpdateTransactionInput) (application.TransactionDetailResult, error) {
	s.owner, s.id, s.input = owner, id, input
	s.calls++
	return s.result, s.err
}
func editServer(s *editHTTPStub, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	e := httpapi.New(health.New(nil, nil, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	ledgerhttp.RegisterTransactionEdit(e, s, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), cookies)
	return e
}
func TestTransactionEditHTTPUsesOwnerAndExactMoneyWithoutCreationKey(t *testing.T) {
	s := &editHTTPStub{result: application.TransactionDetailResult{TransactionResult: application.TransactionResult{ID: "30000000-0000-0000-0000-000000000001", Type: "expense", AmountMinor: 99999999999999, OccurredAt: time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC), Version: 2}, SourceAccountArchived: true}}
	var logs bytes.Buffer
	r := httptest.NewRecorder()
	editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, editBody))
	if r.Code != 200 || s.owner != "owner-1" || s.id != s.result.ID || s.input.AmountMinor != 99999999999999 || s.input.Version != 1 || !s.input.OccurredAt.Equal(s.result.OccurredAt) {
		t.Fatalf("response=%d %s stub=%#v", r.Code, r.Body.String(), s)
	}
	var body ledgerhttp.TransactionDetailResponse
	if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.AmountMinor != "99999999999999" || body.Version != 2 || !body.SourceAccountArchived {
		t.Fatalf("body=%#v", body)
	}
	r = httptest.NewRecorder()
	editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodGet, editPath, ""))
	if r.Code != 200 || s.calls != 2 {
		t.Fatalf("read=%d %s", r.Code, r.Body.String())
	}
}
