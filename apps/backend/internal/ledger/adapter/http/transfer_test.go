package ledgerhttp_test

import (
	"bytes"
	"context"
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

type transferHTTPStub struct {
	owner, key string
	input      application.CreateTransferInput
	calls      int
	err        error
}

func (s *transferHTTPStub) CreateTransfer(_ context.Context, owner, key string, input application.CreateTransferInput) (application.TransferResult, error) {
	s.owner, s.key, s.input = owner, key, input
	s.calls++
	return application.TransferResult{ID: "30000000-0000-4000-8000-000000000001", Version: 1}, s.err
}

func TestTransferHTTPUsesSessionAndSafeRoleErrors(t *testing.T) {
	for _, failure := range []struct {
		err    error
		status int
		field  string
	}{
		{nil, 201, ""},
		{&application.ValidationError{FieldErrors: map[string][]string{"sourceAccountId": {"invalid"}, "userId": {"SECRET_OWNER"}}}, 422, "sourceAccountId"},
		{&application.ValidationError{FieldErrors: map[string][]string{"destinationAccountId": {"invalid"}}}, 422, "destinationAccountId"},
		{application.ErrIdempotencyConflict, 409, ""},
		{errors.New("SECRET_DRIVER"), 500, ""},
	} {
		s := &transferHTTPStub{err: failure.err}
		var logs bytes.Buffer
		cookies := webcookie.NewPolicy(false)
		server := httpapi.New(health.New(nil, nil, time.Second), slog.New(slog.NewJSONHandler(&logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
		ledgerhttp.RegisterTransfer(server, s, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
			return authapplication.CurrentSession{UserID: "owner-1"}, nil
		}), cookies)
		body := `{"sourceAccountId":"10000000-0000-4000-8000-000000000001","destinationAccountId":"10000000-0000-4000-8000-000000000002","amountMinor":"10000","note":"SECRET_NOTE","occurredAt":"2026-09-28T19:00:00+07:00"}`
		r := authorizedRequest(http.MethodPost, "/api/transactions/transfer", body)
		r.Header.Set("Idempotency-Key", "transfer-http-intent-12345")
		response := httptest.NewRecorder()
		server.ServeHTTP(response, r)
		if response.Code != failure.status || s.calls != 1 || s.owner != "owner-1" || s.input.AmountMinor != 10000 || s.key != "transfer-http-intent-12345" || s.input.OccurredAt.UTC().Format(time.RFC3339) != "2026-09-28T12:00:00Z" {
			t.Fatalf("status=%d input=%#v body=%s", response.Code, s.input, response.Body.String())
		}
		if failure.field != "" && !strings.Contains(response.Body.String(), failure.field) {
			t.Fatalf("missing field=%s body=%s", failure.field, response.Body.String())
		}
		for _, secret := range []string{"SECRET_NOTE", "SECRET_OWNER", "SECRET_DRIVER"} {
			if strings.Contains(logs.String()+response.Body.String(), secret) {
				t.Fatalf("leaked %s", secret)
			}
		}
		if !strings.Contains(logs.String(), `"route":"/api/transactions/transfer"`) {
			t.Fatalf("route log=%s", logs.String())
		}
	}
}
