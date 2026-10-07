package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type lifecycleHTTPStub struct {
	calls            int
	owner, id, token string
	version          int32
	err              error
}

func (s *lifecycleHTTPStub) DeleteTransaction(_ context.Context, owner, id string, version int32) (application.DeleteTransactionResult, error) {
	s.calls++
	s.owner, s.id, s.version = owner, id, version
	return application.DeleteTransactionResult{UndoToken: base64.RawURLEncoding.EncodeToString(make([]byte, 32)), UndoExpiresAt: time.Date(2026, 10, 7, 12, 0, 10, 0, time.UTC), ServerTime: time.Date(2026, 10, 7, 12, 0, 0, 123, time.UTC)}, s.err
}
func (s *lifecycleHTTPStub) UndoTransaction(_ context.Context, owner, token string) (application.TransactionDetailResult, error) {
	s.calls++
	s.owner, s.token = owner, token
	return application.TransactionDetailResult{TransactionResult: application.TransactionResult{ID: "30000000-0000-0000-0000-000000000001", Type: "income", Version: 3}}, s.err
}
func lifecycleServer(s *lifecycleHTTPStub, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	e := httpapi.New(health.New(nil, nil, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	ledgerhttp.RegisterTransactionLifecycle(e, s, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), cookies)
	return e
}
func TestTransactionLifecycleHTTPGuardsAndDecoding(t *testing.T) {
	token := base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	for _, endpoint := range []struct{ method, path, body string }{{"DELETE", editPath, `{"version":1}`}, {"POST", "/api/transactions/undo", `{"undoToken":"` + token + `"}`}} {
		for _, body := range []string{"null", "[]", "{}", "{", endpoint.body + " {}", strings.Repeat("x", 16385), `{"userId":"foreign"}`, `{"version":0}`, `{"undoToken":"invalid"}`} {
			s := &lifecycleHTTPStub{}
			var logs bytes.Buffer
			r := httptest.NewRecorder()
			lifecycleServer(s, &logs).ServeHTTP(r, authorizedRequest(endpoint.method, endpoint.path, body))
			if r.Code < 400 || s.calls != 0 {
				t.Fatalf("method=%s body=%s status=%d", endpoint.method, body, r.Code)
			}
			if len(body) > 16384 && r.Code != 413 {
				t.Fatal("missing body limit")
			}
		}
		for _, mutate := range []func(*http.Request){func(r *http.Request) { r.Header.Del("Cookie") }, func(r *http.Request) { r.Header.Del("X-CSRF-Token") }, func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }, func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") }} {
			s := &lifecycleHTTPStub{}
			var logs bytes.Buffer
			r := httptest.NewRecorder()
			req := authorizedRequest(endpoint.method, endpoint.path, endpoint.body)
			mutate(req)
			lifecycleServer(s, &logs).ServeHTTP(r, req)
			if r.Code < 400 || s.calls != 0 {
				t.Fatal("unguarded mutation")
			}
		}
		s := &lifecycleHTTPStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		lifecycleServer(s, &logs).ServeHTTP(r, authorizedRequest(endpoint.method, endpoint.path, endpoint.body))
		if r.Code != 200 || s.owner != "owner-1" || s.calls != 1 || r.Header().Get("Cache-Control") != "no-store" || !strings.Contains(logs.String(), `"route":"`+strings.Replace(endpoint.path, "30000000-0000-0000-0000-000000000001", ":id", 1)+`"`) {
			t.Fatalf("response=%d %s logs=%s", r.Code, r.Body.String(), logs.String())
		}
		if strings.Contains(logs.String(), token) {
			t.Fatal("token logged")
		}
		if endpoint.method == "DELETE" && (!strings.Contains(r.Body.String(), `"serverTime":"2026-10-07T12:00:00.000000123Z"`) || !strings.Contains(r.Body.String(), `"undoExpiresAt":"2026-10-07T12:00:10Z"`)) {
			t.Fatalf("missing UTC nanosecond clock reference: %s", r.Body.String())
		}
	}
}
func TestTransactionLifecycleHTTPErrorContracts(t *testing.T) {
	for _, tc := range []struct {
		err    error
		status int
		code   string
	}{{domain.ErrUndoExpired, 410, "UNDO_EXPIRED"}, {application.ErrTransactionNotFound, 404, "NOT_FOUND"}, {errors.New("SECRET_DRIVER"), 500, "INTERNAL_ERROR"}, {&application.ValidationError{FieldErrors: map[string][]string{"undoToken": {"invalid"}, "userId": {"SECRET_OWNER"}}}, 422, "VALIDATION_ERROR"}, {&application.TransactionConflictError{Current: application.TransactionDetailResult{TransactionResult: application.TransactionResult{ID: "id", Version: 4}}}, 409, "RESOURCE_CONFLICT"}} {
		s := &lifecycleHTTPStub{err: tc.err}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		lifecycleServer(s, &logs).ServeHTTP(r, authorizedRequest("DELETE", editPath, `{"version":1}`))
		if r.Code != tc.status || !strings.Contains(r.Body.String(), tc.code) || r.Header().Get("X-Request-ID") == "" || strings.Contains(r.Body.String()+logs.String(), "SECRET") {
			t.Fatalf("response=%d %s", r.Code, r.Body.String())
		}
	}
}
