package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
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
